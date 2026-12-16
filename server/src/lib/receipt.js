// Turns raw OCR text from a receipt into { merchant, date, total, items }.
// OCR output is noisy, so every step is a tolerant heuristic with a fallback.

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const SKIP_HEADER = /receipt|invoice|tax|ntn|strn|gst|tel|phone|ph[:#]|www\.|http|@|address|street|road|plaza|block|sector|cashier|order|table|welcome|thank|pos|bill no|date|time/i;
const NOT_ITEM = /total|sub ?total|tax|gst|vat|service|discount|cash|change|card|tendered|balance|amount due|payable|round|tip|visa|master|qty|price|items?:|rs\.?\s*$|net amount|invoice|bill no|receipt no|order|table|ntn|strn|tel|phone|date|time|token|cashier|counter/i;

/** Parses "1,250.00", "Rs. 1,250", "PKR 1250/-" and similar into a number. */
export function parseAmount(s) {
  // OCR often reads 0 as the letter O inside numbers ("12,5OO").
  const fixed = String(s).replace(/\d[\d,.oO]*/g, (run) => run.replace(/[oO]/g, "0"));
  const m = fixed.match(/(\d{1,3}(?:[,\s]\d{3})+|\d+)(?:\.(\d{1,2}))?/);
  if (!m) return null;
  const n = Number(m[1].replace(/[,\s]/g, "") + (m[2] ? `.${m[2]}` : ""));
  return Number.isFinite(n) ? n : null;
}

/** Last number on a line, which on receipts is almost always the price column. */
function trailingAmount(line) {
  const all = [...line.matchAll(/(\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?/g)];
  if (!all.length) return null;
  return parseAmount(all.at(-1)[0]);
}

export function parseDate(text, now = new Date()) {
  const t = text.toLowerCase();
  let m = t.match(/\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if (m) return safeDate(+m[1], +m[2], +m[3]);
  m = t.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/);
  if (m) {
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    // Day first (as written in Pakistan and the UK), unless the second number cannot be a month.
    return +m[2] > 12 ? safeDate(y, +m[1], +m[2]) : safeDate(y, +m[2], +m[1]);
  }
  m = t.match(/\b(\d{1,2})(?:st|nd|rd|th)?[\s-]+([a-z]{3})[a-z]*[\s,-]+(\d{4})\b/);
  if (m && MONTHS.includes(m[2])) return safeDate(+m[3], MONTHS.indexOf(m[2]) + 1, +m[1]);
  m = t.match(/\b([a-z]{3})[a-z]*[\s.-]+(\d{1,2})(?:st|nd|rd|th)?,?[\s-]+(\d{4})\b/);
  if (m && MONTHS.includes(m[1])) return safeDate(+m[3], MONTHS.indexOf(m[1]) + 1, +m[2]);
  return null;

  function safeDate(y, mo, d) {
    const date = new Date(Date.UTC(y, mo - 1, d, 12));
    if (date.getUTCMonth() !== mo - 1 || y < 2000 || date > new Date(now.getTime() + 86400000 * 2)) return null;
    return date;
  }
}

export function parseMerchant(lines) {
  for (const raw of lines.slice(0, 6)) {
    const line = raw.replace(/[^A-Za-z0-9&'. -]/g, " ").replace(/\s+/g, " ").trim();
    const letters = (line.match(/[A-Za-z]/g) ?? []).length;
    if (letters < 3 || SKIP_HEADER.test(line) || /^\d/.test(line)) continue;
    return line
      .toLowerCase()
      .replace(/(^|[\s.-])([a-z])/g, (_, sep, c) => sep + c.toUpperCase())
      .slice(0, 60);
  }
  return null;
}

export function parseTotal(lines) {
  const ranked = [
    /grand\s*total|total\s*payable|net\s*payable|amount\s*payable/i,
    /total\s*(amount|due)|amount\s*due|net\s*(total|amount)|balance\s*due/i,
    /^(?!.*sub).*\btotal\b/i,
  ];
  for (const re of ranked) {
    const line = [...lines].reverse().find((l) => re.test(l) && trailingAmount(l) != null);
    if (line) return trailingAmount(line);
  }
  // Fallback: the largest amount that looks like money.
  const amounts = lines.map((l) => (/\d+\.\d{2}\b|rs|pkr/i.test(l) ? trailingAmount(l) : null)).filter((n) => n != null && n < 10_000_000);
  return amounts.length ? Math.max(...amounts) : null;
}

export function parseItems(lines) {
  const items = [];
  for (const line of lines) {
    if (NOT_ITEM.test(line)) continue;
    const m = line.match(/^\s*(?:(\d+)\s*[xX@]?\s+)?([A-Za-z][A-Za-z0-9 &'().,/-]{1,40}?)\s{1,}(?:[xX@]\s*\d+\s+)?(?:rs\.?\s*)?((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)\s*$/i);
    if (!m) continue;
    // OCR sometimes reads a leading letter O as zero ("0il").
    const name = m[2].replace(/\s+\d+$/, "").replace(/\b0(?=[a-z])/gi, "O").trim();
    const amount = parseAmount(m[3]);
    if (!amount || name.length < 2 || /^\d+$/.test(name)) continue;
    items.push({ name, amount, qty: m[1] ? Number(m[1]) : 1 });
  }
  return items.slice(0, 30);
}

export function parseReceipt(text, now = new Date()) {
  const lines = String(text)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  let total = parseTotal(lines);
  // A line item can never cost more than the whole receipt.
  const items = parseItems(lines).filter((i) => total == null || i.amount <= total);
  const itemSum = items.reduce((s, i) => s + i.amount, 0);
  if (total == null && itemSum) total = itemSum;
  return {
    merchant: parseMerchant(lines),
    date: parseDate(lines.join("\n"), now),
    total,
    items,
    currency: /\$|usd/i.test(text) ? "USD" : "PKR",
  };
}
