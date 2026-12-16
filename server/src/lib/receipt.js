// Turns raw OCR text from a receipt into { merchant, date, total, items }.
// OCR output is noisy, so every step is a tolerant heuristic with a fallback.
// Bank transfer receipts (a screenshot of "money sent") are read too: the recipient becomes the merchant.
import { amountsIn, looksLikeId, parseAmount } from "./money.js";

export { parseAmount };

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const SKIP_HEADER = /receipt|invoice|tax|ntn|strn|gst|tel|phone|ph[:#]|www\.|http|@|address|street|road|plaza|block|sector|cashier|order|table|welcome|thank|pos|bill no|date|time|successful|transaction|transfer|payment|sent|bank|account|reference|status/i;
const NOT_ITEM = /total|sub ?total|tax|gst|vat|service|discount|cash|change|card|tendered|balance|amount|due|payable|round|tip|visa|master|qty|price|items?:|rs\.?\s*$|net amount|invoice|bill no|receipt no|order|table|ntn|strn|tel|phone|date|time|token|cashier|counter|fee|charges|transaction|reference|ref|iban|account/i;
// Lines whose numbers are never the amount paid.
const NOT_MONEY = /balance|available|limit|iban|account|a\/c|acc(t)?\s*(no|#)|card no|cnic|mobile|phone|reference|ref\s*(no|#)|transaction\s*(id|no|#)|\btid\b|\bstan\b|rrn|trx|time|date/i;

/** Money amounts on a line, skipping ids such as transaction numbers. */
const moneyOn = (line) => amountsIn(line).filter((a) => !looksLikeId(a));

/** Last money amount on a line, which on receipts is almost always the price column. */
function trailingAmount(line) {
  return moneyOn(line).at(-1)?.value ?? null;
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

export const titleCase = (s) =>
  String(s)
    .toLowerCase()
    .replace(/(^|[\s.(-])([a-z])/g, (_, sep, c) => sep + c.toUpperCase())
    .trim();

export function parseMerchant(lines) {
  for (const raw of lines.slice(0, 6)) {
    const line = raw.replace(/[^A-Za-z0-9&'. -]/g, " ").replace(/\s+/g, " ").trim();
    const letters = (line.match(/[A-Za-z]/g) ?? []).length;
    if (letters < 3 || SKIP_HEADER.test(line) || /^\d/.test(line)) continue;
    return titleCase(line).slice(0, 60);
  }
  return null;
}

// ---------- bank transfer receipts ----------

export const TRANSFER_HINT = /\b(ibft|raast|funds? transfer|money transfer|transfer(red)? (successful|to)|beneficiary|recipient|sent to|paid to|account title|easypaisa|jazz ?cash|sadapay|nayapay|transaction (successful|id))\b/i;
const RECIPIENT_LABEL = /^\s*(to|paid to|sent to|transfer(red)? to|beneficiary(?: name| title)?|recipient(?: name)?|receiver(?: name)?|account title|merchant(?: name)?|payee)\s*[:\-]?\s*(.*)$/i;

/** The person or shop a transfer went to, from a "To: ..." or "Beneficiary Name" line (value on the same or next line). */
export function parseRecipient(lines) {
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(RECIPIENT_LABEL);
    if (!m) continue;
    const candidates = [m[3], lines[i + 1]].filter(Boolean);
    for (const c of candidates) {
      const name = cleanName(c);
      if (name) return name;
    }
  }
  return null;
}

/** Keeps the name part of "CHAAYE KHANA (Meezan Bank) PK36MEZN0001..." and drops account numbers. */
export function cleanName(s) {
  const name = String(s)
    .replace(/\(.*?\)/g, " ")
    .replace(/\b(pk\d{2}[a-z]{4}\S*|\d[\d\s-]{5,}\d|a\/c.*|account.*|iban.*|bank\s*:.*)$/i, " ")
    .replace(/[^A-Za-z&'. -]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const letters = (name.match(/[A-Za-z]/g) ?? []).length;
  if (letters < 3 || NOT_MONEY.test(name) || /^(pkr|rs|amount|from|to)$/i.test(name)) return null;
  return titleCase(name).slice(0, 60);
}

// ---------- totals and items ----------

export function parseTotal(lines) {
  const ranked = [
    /grand\s*total|total\s*payable|net\s*payable|amount\s*payable/i,
    /(transfer(red)?|transaction|sent|paid|payment|debit(ed)?)\s*amount|amount\s*(transferred|sent|paid|debited)/i,
    /total\s*(amount|due)|amount\s*due|net\s*(total|amount)|balance\s*due/i,
    /^(?!.*sub).*\btotal\b/i,
    /^\s*(amount|pkr|rs\.?)\b/i,
  ];
  for (const re of ranked) {
    for (let i = lines.length - 1; i >= 0; i--) {
      if (!re.test(lines[i]) || /balance|available|fee|charges/i.test(lines[i])) continue;
      const here = trailingAmount(lines[i]);
      if (here != null) return here;
      // App receipts put the label on one line and the amount on the next.
      const next = lines[i + 1] && !NOT_MONEY.test(lines[i + 1]) ? trailingAmount(lines[i + 1]) : null;
      if (next != null) return next;
    }
  }
  // Fallback: the largest amount that looks like money.
  const amounts = lines
    .filter((l) => !NOT_MONEY.test(l) && /\d+\.\d{2}\b|\d,\d{3}|rs|pkr/i.test(l))
    .map(trailingAmount)
    .filter((n) => n != null && n < 10_000_000);
  return amounts.length ? Math.max(...amounts) : null;
}

export function parseItems(lines) {
  const items = [];
  for (const line of lines) {
    if (NOT_ITEM.test(line)) continue;
    const m = line.match(/^\s*(?:(\d+)\s*[xX@]?\s+)?([A-Za-z][A-Za-z0-9 &'().,/-]{1,40}?)\s{1,}(?:[xX@]\s*\d+\s+)?(?:rs\.?\s*)?((?:\d{1,3}(?:\s?,\s?\d{3})+|\d+)(?:\.\d{1,2})?)\s*$/i);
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
  const transfer = TRANSFER_HINT.test(text);
  let total = parseTotal(lines);
  // A transfer receipt has no line items; on a shop receipt no line item can cost more than the whole bill.
  const items = transfer ? [] : parseItems(lines).filter((i) => total == null || i.amount <= total);
  const itemSum = items.reduce((s, i) => s + i.amount, 0);
  if (total == null && itemSum) total = itemSum;
  return {
    kind: transfer ? "transfer" : "receipt",
    merchant: (transfer && parseRecipient(lines)) || parseMerchant(lines),
    date: parseDate(lines.join("\n"), now),
    total,
    items,
    currency: /\$|usd/i.test(text) ? "USD" : "PKR",
  };
}
