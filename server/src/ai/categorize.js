import { CATEGORIES, categoryFromRules, normaliseMerchant } from "../lib/categories.js";
import { cosine, embed, embedOne } from "./embeddings.js";
import { MerchantRule } from "../models.js";

let prototypes = null;
async function prototypeVectors() {
  prototypes ??= embed(CATEGORIES.filter((c) => c.name !== "Other").map((c) => c.prototype));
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
  const scored = protos.map((p, i) => ({ category: CATEGORIES[i].name, score: cosine(v, p) })).sort((a, b) => b.score - a.score);
  const best = scored[0];
  if (best.score < 0.18) return { category: "Other", confidence: best.score, method: "embedding" };
  return { category: best.category, confidence: Math.round(best.score * 100) / 100, method: "embedding" };
}

/** Remembers a manual correction so future expenses from this merchant land in the right place. */
export async function learn(userId, merchant, category) {
  const key = normaliseMerchant(merchant);
  if (!key) return;
  await MerchantRule.updateOne({ user: userId, merchant: key }, { $set: { category } }, { upsert: true });
}
