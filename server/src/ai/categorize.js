import { EMBEDDED_CATEGORIES, WALLETS, categoryFromRules, normaliseMerchant } from "../lib/categories.js";
import { cosine, embed, embedOne } from "./embeddings.js";
import { MerchantRule } from "../models.js";

let prototypes = null;
async function prototypeVectors() {
  prototypes ??= embed(EMBEDDED_CATEGORIES.map((c) => c.prototype));
  return prototypes;
}

/**
 * Picks a category for an expense in three steps:
 *  1. a rule the user taught by correcting an earlier expense from this merchant
 *  2. a list of well-known merchants
 *  3. embedding similarity between "merchant + items" and each category prototype
 */
export async function categorize(userId, merchant, items = []) {
  const key = normaliseMerchant(merchant);
  if (key && userId) {
    const learned = await MerchantRule.findOne({ user: userId, merchant: key }).lean();
    if (learned) return { category: learned.category, confidence: 1, method: "learned" };
  }
  const ruled = categoryFromRules(merchant ?? "");
  if (ruled) return { category: ruled, confidence: 0.95, method: "merchant list" };

  const text = [merchant, ...items.map((i) => i.name)].filter(Boolean).join(", ");
  if (!text) return { category: "Other", confidence: 0, method: "default" };
  const [v, protos] = await Promise.all([embedOne(text), prototypeVectors()]);
  const scored = protos.map((p, i) => ({ category: EMBEDDED_CATEGORIES[i].name, score: cosine(v, p) })).sort((a, b) => b.score - a.score);
  const best = scored[0];
  if (best.score < 0.18) return { category: "Other", confidence: best.score, method: "embedding" };
  return { category: best.category, confidence: Math.round(best.score * 100) / 100, method: "embedding" };
}

/**
 * Category for a payment read from a bank statement or a transfer receipt. A transfer to a known
 * shop keeps that shop's category (money sent to "Chaaye Khana" is Food & Dining); a transfer
 * to a person, or to anything the rules and the model are unsure about, is an Online Transaction.
 */
export async function categorizePayment(userId, payee, kind = "transfer") {
  const c = await categorize(userId, payee);
  if (c.method === "learned") return c;
  if (WALLETS.test(payee)) return { category: "Online Transactions", confidence: 0.8, method: "statement" };
  if (c.method !== "embedding" && c.method !== "default") return c;
  if (kind === "fee") return { category: "Bills & Utilities", confidence: 0.6, method: "statement" };
  if (kind === "cash") return { category: "Other", confidence: 0.6, method: "statement" };
  if (kind === "bill" && c.confidence < 0.3) return { category: "Bills & Utilities", confidence: 0.6, method: "statement" };
  if (kind === "transfer" && c.confidence < 0.42) return { category: "Online Transactions", confidence: 0.8, method: "statement" };
  return c;
}

/** Remembers a manual correction so future expenses from this merchant land in the right place. */
export async function learn(userId, merchant, category) {
  const key = normaliseMerchant(merchant);
  if (!key) return;
  await MerchantRule.updateOne({ user: userId, merchant: key }, { $set: { category } }, { upsert: true });
}
