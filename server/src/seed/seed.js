// Creates a demo account with ~4 months of realistic spending in PKR, so the
// dashboard, insights and questions have something to work with.
// Runs automatically on an empty database, or manually with `npm run seed`.
import bcrypt from "bcryptjs";
import { Expense, User } from "../models.js";
import { categoryFromRules } from "../lib/categories.js";

export const DEMO = { email: "demo@spendlens.app", password: "spendlens-demo", name: "Demo User" };

// [merchant, typical amount, purchases per month, category override]
const FREQUENT = [
  ["Foodpanda", 1800, 6],
  ["KFC", 1500, 2],
  ["Gloria Jean's Coffees", 950, 3],
  ["Savour Foods", 1100, 2],
  ["Howdy", 2300, 1],
  ["Imtiaz Super Market", 6500, 3],
  ["Carrefour", 9000, 1],
  ["Al-Fatah", 4200, 1],
  ["Careem", 650, 10],
  ["inDrive", 450, 6],
  ["PSO Fuel Station", 5000, 2],
  ["Daraz", 3500, 1.5],
  ["Outfitters", 6000, 0.5],
  ["Cinepax", 1800, 1],
  ["D.Watson Pharmacy", 1500, 1],
  ["Liberty Books", 2500, 0.4],
];

// Payments read from bank statements: [payee, typical amount, times per month, category, statement line].
// Transfers to people land in Online Transactions; transfers to shops keep the shop's category.
const STATEMENT = [
  ["Chaaye Khana", 1200, 3, "Food & Dining", "IBFT TO CHAAYE KHANA"],
  ["Kabul Dhaba", 1600, 1.2, "Food & Dining", "RAAST P2P TO KABUL DHABA"],
  ["Ali Raza", 5000, 1.5, "Online Transactions", "RAAST P2P TO ALI RAZA"],
  ["Sana Malik", 3500, 1, "Online Transactions", "IBFT TO SANA MALIK"],
  ["Hamza", 2000, 1.2, "Online Transactions", "FUNDS TRANSFER TO JAZZCASH - HAMZA"],
  ["Bilal Ahmed", 11135, 0.4, "Online Transactions", "IBFT TO BILAL AHMED"],
];

// [merchant, amount, day of month, amount jitter]
const MONTHLY = [
  ["Nayatel", 4500, 5, 0],
  ["Netflix", 1100, 12, 0],
  ["Spotify", 479, 3, 0],
  ["YouTube Premium", 479, 20, 0],
  ["Shapes Fitness", 6000, 1, 0],
  ["IESCO", 9000, 8, 0.35],
  ["Jazz", 1000, 10, 0.05],
];

function rng(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateExpenses(userId, now = new Date(), days = 130) {
  const rand = rng(7);
  const round = (n) => Math.max(50, Math.round(n / 10) * 10);
  const out = [];
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 12));
  const add = (merchant, amount, date, category, statement) =>
    out.push({
      user: userId,
      merchant,
      amount,
      date,
      category: category ?? categoryFromRules(merchant) ?? "Other",
      source: statement ? "statement" : "seed",
      categorizedBy: statement ? "statement" : "merchant list",
      ...(statement && { note: statement }),
    });

  for (let d = days; d >= 0; d--) {
    const date = new Date(today.getTime() - d * 86400000);
    const weekend = [0, 6].includes(date.getUTCDay());
    for (const [merchant, typical, perMonth] of FREQUENT) {
      const p = (perMonth / 30) * (weekend && /food|kfc|howdy|cinepax|gloria|savour/i.test(merchant) ? 1.6 : 1);
      if (rand() < p) add(merchant, round(typical * (0.6 + rand() * 0.8)), new Date(date.getTime() + Math.floor(rand() * 10) * 3600000));
    }
    for (const [payee, typical, perMonth, category, line] of STATEMENT) {
      if (rand() < perMonth / 30) add(payee, round(typical * (0.7 + rand() * 0.6)), new Date(date.getTime() + Math.floor(rand() * 10) * 3600000), category, line);
    }
    for (const [merchant, amount, day, jitter] of MONTHLY) {
      if (date.getUTCDate() === day) add(merchant, round(amount * (1 + (rand() * 2 - 1) * jitter)), date);
    }
  }
  // A few one-offs that the anomaly detector should notice.
  const ago = (n) => new Date(today.getTime() - n * 86400000);
  add("Foodpanda", 9800, ago(4));
  add("Daraz", 48500, ago(9));
  add("Coursera", 9200, ago(40), "Education");
  // The same transfer as the sample bank receipt, so the demo shows it already read.
  add("Bilal Ahmed", 11135, ago(2), "Online Transactions", "IBFT TO BILAL AHMED");
  return out;
}

export async function seedDemo({ now = new Date() } = {}) {
  await User.deleteOne({ email: DEMO.email });
  const user = await User.create({
    name: DEMO.name,
    email: DEMO.email,
    passwordHash: await bcrypt.hash(DEMO.password, 10),
    budgets: { "Food & Dining": 35000, Groceries: 45000, Transport: 18000, Shopping: 15000, Entertainment: 5000, "Bills & Utilities": 20000 },
  });
  await Expense.deleteMany({ user: user._id });
  const docs = generateExpenses(user._id, now);
  await Expense.insertMany(docs);
  return { user, count: docs.length };
}

if (process.argv[1]?.endsWith("seed.js")) {
  const { connectDb, disconnectDb } = await import("../db.js");
  await import("dotenv/config");
  await connectDb();
  const { count } = await seedDemo();
  console.log(`[seed] demo user ${DEMO.email} with ${count} expenses`);
  await disconnectDb();
}
