// Natural-language questions -> a small, validated query spec -> a MongoDB
// aggregation pipeline. Neither the rule parser nor Claude ever writes the
// pipeline directly: both produce a spec, the spec is validated with Zod,
// and only this file turns it into `$match` / `$group` stages. That keeps
// user text (and model output) out of the database query.
import { z } from "zod";
import mongoose from "mongoose";
import { CATEGORIES, CATEGORY_NAMES } from "./categories.js";

export const QuerySpec = z.object({
  metric: z.enum(["sum", "count", "avg", "max", "list"]),
  groupBy: z.enum(["none", "category", "merchant", "month", "day"]).default("none"),
  category: z.enum(CATEGORY_NAMES).nullable().default(null),
  merchant: z.string().max(60).nullable().default(null),
  from: z.string().nullable().default(null), // ISO date, inclusive
  to: z.string().nullable().default(null), // ISO date, exclusive
  minAmount: z.number().nonnegative().nullable().default(null),
  limit: z.number().int().min(1).max(50).default(10),
  periodLabel: z.string().max(40).nullable().default(null),
});

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const NUM_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12 };

const utc = (y, m, d = 1) => new Date(Date.UTC(y, m, d));
const iso = (d) => d.toISOString().slice(0, 10);

/** Resolves date phrases relative to `now`. Returns { from, to, label } or null. */
export function parsePeriod(q, now = new Date()) {
  const y = now.getUTCFullYear();
  const mo = now.getUTCMonth();
  const today = utc(y, mo, now.getUTCDate());
  const addDays = (d, n) => new Date(d.getTime() + n * 86400000);
  const range = (from, to, label) => ({ from: iso(from), to: iso(to), label });

  if (/\btoday\b/.test(q)) return range(today, addDays(today, 1), "today");
  if (/\byesterday\b/.test(q)) return range(addDays(today, -1), today, "yesterday");
  const weekStart = addDays(today, -((today.getUTCDay() + 6) % 7)); // Monday
  if (/\bthis week\b/.test(q)) return range(weekStart, addDays(today, 1), "this week");
  if (/\blast week\b/.test(q)) return range(addDays(weekStart, -7), weekStart, "last week");
  if (/\bthis month\b/.test(q)) return range(utc(y, mo), addDays(today, 1), "this month");
  if (/\blast month\b/.test(q)) return range(utc(y, mo - 1), utc(y, mo), "last month");
  if (/\bthis year\b/.test(q)) return range(utc(y, 0), addDays(today, 1), "this year");
  if (/\blast year\b/.test(q)) return range(utc(y - 1, 0), utc(y, 0), "last year");

  const lastN = q.match(/\b(?:last|past|previous)\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten|twelve)\s+(day|week|month)s?\b/);
  if (lastN) {
    const n = Number(lastN[1]) || NUM_WORDS[lastN[1]];
    const unit = lastN[2];
    const from = unit === "day" ? addDays(today, -n + 1) : unit === "week" ? addDays(today, -7 * n + 1) : utc(y, mo - n + 1);
    return range(from, addDays(today, 1), `last ${n} ${unit}s`);
  }

  const since = q.match(new RegExp(`\\bsince\\s+(${MONTHS.join("|")}|${MONTHS.map((m) => m.slice(0, 3)).join("|")})\\b`));
  if (since) {
    const idx = MONTHS.findIndex((m) => m.startsWith(since[1]));
    const year = idx > mo ? y - 1 : y;
    return range(utc(year, idx), addDays(today, 1), `since ${MONTHS[idx][0].toUpperCase()}${MONTHS[idx].slice(1)}`);
  }

  const month = q.match(new RegExp(`\\b(${MONTHS.join("|")}|${MONTHS.map((m) => m.slice(0, 3)).join("|")})\\b(?:\\s+(\\d{4}))?`));
  if (month && !(month[1] === "may" && !month[2] && /\bmay i\b|\bi may\b/.test(q))) {
    const idx = MONTHS.findIndex((m) => m.startsWith(month[1]));
    const year = month[2] ? Number(month[2]) : idx > mo ? y - 1 : y;
    const name = MONTHS[idx][0].toUpperCase() + MONTHS[idx].slice(1);
    return range(utc(year, idx), utc(year, idx + 1), `${name} ${year}`);
  }
  return null;
}

export function parseCategory(q) {
  // Longest synonym first so "online shopping" beats "shopping".
  const pairs = CATEGORIES.flatMap((c) => c.synonyms.map((s) => [s, c.name])).sort((a, b) => b[0].length - a[0].length);
  const hit = pairs.find(([s]) => new RegExp(`\\b${s}\\b`).test(q));
  return hit ? hit[1] : null;
}

/** Rule-based question parser. `merchants` is the user's list of known merchant names. */
export function parseQuestion(question, { now = new Date(), merchants = [] } = {}) {
  const q = ` ${question.toLowerCase().replace(/[?!.]/g, " ").replace(/\s+/g, " ")} `;

  let metric = "sum";
  if (/\bhow many\b|\bnumber of\b|\bcount\b|\bhow often\b/.test(q)) metric = "count";
  else if (/\baverage\b|\bavg\b|\bmean\b|\btypical\b/.test(q)) metric = "avg";
  else if (/\bbiggest\b|\blargest\b|\bmost expensive\b|\bhighest\b|\btop \d+ (purchases|expenses|transactions)\b/.test(q)) metric = "max";
  else if (/\blist\b|\bshow\b|\bwhich (purchases|expenses|transactions)\b|\btransactions\b/.test(q)) metric = "list";

  let groupBy = "none";
  if (/\bby category\b|\bper category\b|\beach category\b|\bbreakdown\b|\bwhat (did i|do i) spend (the )?most on\b|\bcategories\b/.test(q)) groupBy = "category";
  else if (/\bby (merchant|shop|store|place)\b|\bwhich (merchant|shop|store|place)s?\b|\bwhere\b|\bmerchants\b|\bshops\b|\bstores\b/.test(q)) groupBy = "merchant";
  else if (/\bper month\b|\bby month\b|\bmonthly\b|\beach month\b|\bmonth by month\b/.test(q)) groupBy = "month";
  else if (/\bper day\b|\bdaily\b|\bby day\b|\beach day\b/.test(q)) groupBy = "day";
  if (groupBy !== "none" && metric === "max") metric = "sum";
  if (groupBy !== "none" && metric === "list") metric = "sum";

  const top = q.match(/\btop (\d+)\b/);
  const limit = top ? Math.min(50, Number(top[1])) : metric === "max" ? 5 : 10;

  const period = parsePeriod(q, now);
  const merchant = [...merchants].sort((a, b) => b.length - a.length).find((m) => m.length > 2 && q.includes(` ${m.toLowerCase()}`)) ?? null;
  const category = merchant ? null : parseCategory(q);

  const over = q.match(/\b(?:over|above|more than|greater than|bigger than)\s+(?:rs\.?\s*|pkr\s*)?(\d[\d,]*)(k)?\b/);
  const minAmount = over ? Number(over[1].replace(/,/g, "")) * (over[2] ? 1000 : 1) : null;

  return QuerySpec.parse({
    metric,
    groupBy,
    category,
    merchant,
    from: period?.from ?? null,
    to: period?.to ?? null,
    minAmount,
    limit,
    periodLabel: period?.label ?? null,
  });
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Builds the aggregation pipeline for a validated spec, always scoped to one user. */
export function buildPipeline(spec, userId) {
  const match = { user: typeof userId === "string" ? new mongoose.Types.ObjectId(userId) : userId };
  if (spec.category) match.category = spec.category;
  if (spec.merchant) match.merchant = { $regex: `^${escapeRe(spec.merchant)}$`, $options: "i" };
  if (spec.from || spec.to) {
    match.date = {};
    if (spec.from) match.date.$gte = new Date(`${spec.from}T00:00:00Z`);
    if (spec.to) match.date.$lt = new Date(`${spec.to}T00:00:00Z`);
  }
  if (spec.minAmount != null) match.amount = { $gt: spec.minAmount };

  const pipeline = [{ $match: match }];
  if (spec.metric === "list" || spec.metric === "max") {
    pipeline.push(
      { $sort: spec.metric === "max" ? { amount: -1 } : { date: -1 } },
      { $limit: spec.limit },
      { $project: { _id: 0, merchant: 1, amount: 1, date: 1, category: 1 } },
    );
    return pipeline;
  }

  const keyExpr = {
    none: null,
    category: "$category",
    merchant: "$merchant",
    month: { $dateToString: { format: "%Y-%m", date: "$date" } },
    day: { $dateToString: { format: "%Y-%m-%d", date: "$date" } },
  }[spec.groupBy];
  const acc = { sum: { $sum: "$amount" }, count: { $sum: 1 }, avg: { $avg: "$amount" } }[spec.metric];
  pipeline.push({ $group: { _id: keyExpr, value: acc, count: { $sum: 1 } } });
  if (spec.groupBy === "month" || spec.groupBy === "day") pipeline.push({ $sort: { _id: 1 } });
  else if (spec.groupBy !== "none") pipeline.push({ $sort: { value: -1 } }, { $limit: spec.limit });
  return pipeline;
}

const money = (n) => `Rs ${Math.round(n).toLocaleString("en-US")}`;

/** Writes a one-line answer for the result rows. */
export function describeAnswer(spec, rows) {
  const cat = spec.category ? `${spec.category} ` : ""; // adjective: "Groceries expense"
  const at = spec.merchant ? ` at ${spec.merchant}` : "";
  const when = spec.periodLabel ? ` ${/^\w+ \d{4}$/.test(spec.periodLabel) ? "in " : ""}${spec.periodLabel}` : "";
  const over = spec.minAmount ? ` over ${money(spec.minAmount)}` : "";
  const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  if (!rows.length) return `No matching ${cat}expenses${at}${over}${when}.`;

  if (spec.metric === "max") {
    const top = rows[0];
    const lead = rows.length > 1 ? `Your ${rows.length} biggest ${cat}expenses${at}${over}${when} are below. The largest` : `Your biggest ${cat}expense${at}${over}${when}`;
    return `${lead} was ${money(top.amount)} at ${top.merchant}.`;
  }
  if (spec.metric === "list") return `Here are your latest ${plural(rows.length, `${cat}expense`)}${at}${over}${when}.`;
  if (spec.groupBy === "none") {
    const v = rows[0].value;
    if (spec.metric === "count") return `You made ${plural(v, `${cat}purchase`)}${at}${over}${when}.`;
    if (spec.metric === "avg") return `Your average ${cat}expense${at}${when} was ${money(v)} across ${plural(rows[0].count, "purchase")}.`;
    const on = spec.category ? ` on ${spec.category}` : "";
    return `You spent ${money(v)}${on}${at}${over}${when} across ${plural(rows[0].count, "purchase")}.`;
  }
  const lead = rows[0];
  const label = spec.groupBy === "category" ? "category" : spec.groupBy === "merchant" ? "merchant" : spec.groupBy;
  if (spec.groupBy === "month" || spec.groupBy === "day") {
    const total = rows.reduce((s, r) => s + r.value, 0);
    return `${rows.length} ${label}s${when}, ${spec.metric === "count" ? `${total} purchases` : `${money(total)}`} in total.`;
  }
  return `Top ${label}${when}: ${lead._id} with ${spec.metric === "count" ? `${lead.value} purchases` : money(lead.value)}.`;
}
