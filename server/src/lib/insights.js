// Pure functions that turn a list of expenses into insights.

export function median(xs) {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * Flags expenses that are unusually large for their category, using the
 * median and median absolute deviation (robust to the outliers we are
 * looking for, unlike mean and standard deviation).
 */
export function findAnomalies(expenses, { minHistory = 5 } = {}) {
  // Compare with the same merchant when there is enough history (fuel is not
  // "unusual" just because most transport spending is cheap rides), and fall
  // back to the category otherwise.
  const group = (keyOf) => {
    const map = new Map();
    for (const e of expenses) {
      const k = keyOf(e);
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(e.amount);
    }
    const stats = new Map();
    for (const [k, amounts] of map) {
      if (amounts.length < minHistory) continue;
      const med = median(amounts);
      const mad = median(amounts.map((a) => Math.abs(a - med))) || med * 0.25;
      stats.set(k, { med, mad });
    }
    return stats;
  };
  const byMerchant = group((e) => e.merchant.toLowerCase());
  const byCategory = group((e) => e.category);
  const statsFor = (e) => byMerchant.get(e.merchant.toLowerCase()) ?? byCategory.get(e.category);

  return expenses
    .filter((e) => {
      const s = statsFor(e);
      return s && e.amount > s.med + 3.5 * s.mad && e.amount > 2.2 * s.med;
    })
    .map((e) => {
      const s = statsFor(e);
      return { ...e, typical: Math.round(s.med), times: Math.round((e.amount / s.med) * 10) / 10 };
    })
    .sort((a, b) => b.times - a.times);
}

/**
 * Detects subscriptions and other recurring payments: the same merchant at
 * roughly monthly intervals (25-35 days) with a stable amount.
 */
export function findRecurring(expenses, now = new Date()) {
  const byMerchant = new Map();
  for (const e of expenses) {
    const k = e.merchant.toLowerCase();
    if (!byMerchant.has(k)) byMerchant.set(k, []);
    byMerchant.get(k).push(e);
  }
  const out = [];
  for (const list of byMerchant.values()) {
    if (list.length < 3) continue;
    const sorted = [...list].sort((a, b) => new Date(a.date) - new Date(b.date));
    const gaps = sorted.slice(1).map((e, i) => (new Date(e.date) - new Date(sorted[i].date)) / 86400000);
    const monthly = gaps.filter((g) => g >= 25 && g <= 35).length / gaps.length >= 0.75;
    const amounts = sorted.map((e) => e.amount);
    const mean = amounts.reduce((a, b) => a + b, 0) / amounts.length;
    const cv = Math.sqrt(amounts.reduce((s, a) => s + (a - mean) ** 2, 0) / amounts.length) / mean;
    if (!monthly || cv > 0.15) continue;
    const last = sorted.at(-1);
    // Monthly bills land on the same day next month (clamped for short months).
    const ld = new Date(last.date);
    const daysInNext = new Date(Date.UTC(ld.getUTCFullYear(), ld.getUTCMonth() + 2, 0)).getUTCDate();
    const next = new Date(Date.UTC(ld.getUTCFullYear(), ld.getUTCMonth() + 1, Math.min(ld.getUTCDate(), daysInNext), ld.getUTCHours()));
    out.push({
      merchant: last.merchant,
      category: last.category,
      amount: Math.round(mean),
      occurrences: sorted.length,
      lastDate: last.date,
      nextDate: next,
      dueInDays: Math.round((next - now) / 86400000),
    });
  }
  return out.sort((a, b) => b.amount - a.amount);
}

// Bills and subscriptions are paid once a month, so a straight-line projection
// would double-count them; their projection is simply what has been paid.
const FIXED = new Set(["Bills & Utilities", "Subscriptions"]);

/** Spend vs budget for the month, with a straight-line projection to month end for variable spending. */
export function budgetStatus(spentByCategory, budgets, now = new Date(), monthKey) {
  const [y, m] = monthKey.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const isCurrent = now.getUTCFullYear() === y && now.getUTCMonth() === m - 1;
  const elapsed = isCurrent ? now.getUTCDate() : daysInMonth;
  return Object.entries(budgets)
    .filter(([, limit]) => limit > 0)
    .map(([category, limit]) => {
      const spent = spentByCategory[category] ?? 0;
      const projected = FIXED.has(category) ? spent : Math.round((spent / elapsed) * daysInMonth);
      return {
        category,
        limit,
        spent,
        projected,
        status: spent > limit ? "over" : projected > limit ? "at-risk" : "ok",
      };
    })
    .sort((a, b) => b.spent / b.limit - a.spent / a.limit);
}
