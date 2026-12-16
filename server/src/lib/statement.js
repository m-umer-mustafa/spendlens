// Reads a bank statement (OCR text from a screenshot, or the text layer of a PDF) into the
// payments that left the account. Money received is counted but never turned into an expense.
//
// A statement row looks like:  05/12/2026  IBFT TO CHAAYE KHANA REF 88213   1,250.00   45,300.00
// Columns are lost in OCR, so each row is: a date, a description, then one to three amounts
// (debit or credit, and usually the running balance).
import { amountsIn, looksLikeId, repairNumbers } from "./money.js";
import { cleanName, parseDate, titleCase } from "./receipt.js";

const MON = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*";
// A date at the start of a row, in the formats banks print.
const ROW_DATE = new RegExp(
  `^\\s*(\\d{4}[-/.]\\d{1,2}[-/.]\\d{1,2}|\\d{1,2}[-/.]\\d{1,2}[-/.]\\d{2,4}|\\d{1,2}[\\s-]${MON}[\\s,-]+\\d{2,4}|${MON}[\\s.-]+\\d{1,2},?[\\s-]+\\d{4})\\b`,
  "i",
);
const STATEMENT_HINT = /statement|opening balance|closing balance|balance b\/?f|brought forward|transaction history|account activity|withdrawals?\s+deposits?|debit\s+credit/i;

const CREDIT_WORDS = /\b(cr|credit(ed)?|received|receive|from|deposit(ed)?|salary|payroll|inward|incoming|refund(ed)?|reversal|reversed|profit|interest|cash ?in|cashback)\b/i;
const DEBIT_WORDS = /\b(dr|debit(ed)?|to|sent|paid|payment|purchase|pos|withdrawal|atm|bill|charges?|fee|fed|outward|outgoing|top ?up|recharge|cash ?out)\b/i;
const SKIP_ROW = /opening balance|closing balance|balance b\/?f|brought forward|carried forward|total (debits?|credits?)|page \d/i;

/** Does this text look like a statement (many dated rows with amounts) rather than one receipt? */
export function looksLikeStatement(text) {
  const rows = String(text)
    .split(/\r?\n/)
    .filter((l) => ROW_DATE.test(l) && amountsIn(l.replace(ROW_DATE, "")).some((a) => !looksLikeId(a)));
  return rows.length >= 3 || (rows.length >= 2 && STATEMENT_HINT.test(text));
}

/** Splits the text into rows: a dated line plus any undated lines that continue its description. */
function rows(text) {
  const out = [];
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.replace(/\s+/g, " ").trim();
    if (!line || SKIP_ROW.test(line)) {
      // A "Balance b/f" line still gives the starting balance.
      const bf = SKIP_ROW.test(line) && /opening|b\/?f|brought/i.test(line) ? amountsIn(line).filter((a) => !looksLikeId(a)).at(-1) : null;
      if (bf) out.push({ opening: bf.value });
      continue;
    }
    const m = line.match(ROW_DATE);
    if (m) out.push({ dateText: m[1], rest: line.slice(m[0].length).trim() });
    else if (out.length && !out.at(-1).opening && out.at(-1).rest.length < 160) out.at(-1).rest += ` ${line}`;
  }
  return out;
}

/** Who the money went to, from the row's description. */
export function payeeFrom(description) {
  const d = description.replace(/\s+/g, " ").trim();
  const patterns = [
    /\b(?:ibft|raast|p2p|funds? transfer|fund trf|ft|transfer|trf|sent|paid|payment)\b.*?\bto\b[:\s]+(.+)/i,
    /\bto\b[:\s]+(.+)/i,
    /\b(?:pos|purchase|card purchase|debit card|online purchase|e-?commerce)\b(?:\s+(?:at|@|purchase|txn))?[:\s-]+(.+)/i,
    /\b(?:bill payment|bill pay|utility bill|ubp)\b[:\s-]+(.+)/i,
    /\b(?:mobile top ?up|top ?up|recharge)\b[:\s-]+(.+)/i,
  ];
  for (const re of patterns) {
    const m = d.match(re);
    if (m) {
      const raw = m[1].replace(/\b(ref|tid|stan|rrn|trx|txn|id|no)\b[\s:#.-]*\S*.*$/i, "");
      // "JazzCash - Ali Raza": the person matters more than the wallet.
      const person = cleanName(raw.replace(/^\s*(jazz ?cash|easy ?paisa|sada ?pay|naya ?pay|u ?paisa|zindigi)\b\s*[-:/]?\s*/i, ""));
      const name = person ?? cleanName(raw);
      if (name) return name;
    }
  }
  if (/\batm\b|cash withdrawal/i.test(d)) return "ATM cash withdrawal";
  if (/\b(charges?|fee|fed|excise|tax|sms alert)\b/i.test(d)) return "Bank charges";
  return cleanName(d.replace(/\b(ref|tid|stan|rrn|trx|txn)\b.*$/i, "")) ?? titleCase(d).slice(0, 60);
}

/** What kind of payment the description describes, for categorising. */
export function paymentKind(description) {
  if (/\b(ibft|raast|p2p|funds? transfer|fund trf|transfer|trf|sent to|easypaisa|jazz ?cash|sadapay|nayapay|wallet)\b/i.test(description)) return "transfer";
  if (/\bpos\b|purchase|debit card|e-?commerce/i.test(description)) return "card";
  if (/bill|top ?up|recharge/i.test(description)) return "bill";
  if (/\batm\b|cash withdrawal/i.test(description)) return "cash";
  if (/charges?|fee|\bfed\b|excise/i.test(description)) return "fee";
  return "other";
}

/**
 * Parses statement text into { payments, received, skipped }.
 * Direction is decided by the running balance when there is one (a falling balance means money
 * went out), otherwise by explicit Dr/Cr marks and words such as "to", "from", "salary".
 */
export function parseStatement(text, now = new Date()) {
  const payments = [];
  let received = 0;
  let receivedTotal = 0;
  let skipped = 0;
  let balance = null;

  for (const row of rows(text)) {
    if (row.opening != null) {
      balance = row.opening;
      continue;
    }
    // "05-Dec-26": parseDate wants a four-digit year after a month name.
    const date = parseDate(row.dateText.replace(/([a-z]{3})[a-z]*([\s,.-]+)(\d{2})$/i, (_, mon, sep, yy) => `${mon}${sep}20${yy}`), now);
    const { description, amounts, marks } = splitRow(row.rest);
    if (!date || !amounts.length || !description) {
      skipped++;
      continue;
    }

    let amount = amounts[0].value;
    let newBalance = amounts.length >= 2 ? amounts.at(-1).value : null;
    let direction = null;

    // 1. Explicit marks next to the amounts: "1,250.00 DR", "-1,250", "(1,250.00)".
    if (/\bdr\b|-\s*\d|\(\s*\d/i.test(marks)) direction = "out";
    else if (/\bcr\b|\+\s*\d/i.test(marks)) direction = "in";
    // 2. The running balance: debit, credit, balance columns.
    if (newBalance != null && balance != null) {
      const diff = Math.round((newBalance - balance) * 100) / 100;
      if (Math.abs(Math.abs(diff) - amount) < 0.01 || amounts.length === 3) {
        if (!direction) direction = diff < 0 ? "out" : "in";
        if (amounts.length === 3) amount = Math.abs(diff) || amount;
      }
    }
    // 3. Words in the description.
    if (!direction) {
      const credit = CREDIT_WORDS.test(description) && !/\bto\b/i.test(description);
      direction = credit ? "in" : DEBIT_WORDS.test(description) ? "out" : "out";
    }
    if (newBalance != null) balance = newBalance;

    if (direction === "in") {
      received++;
      receivedTotal += amount;
      continue;
    }
    payments.push({
      date: date.toISOString().slice(0, 10),
      description: description.slice(0, 160),
      payee: payeeFrom(description),
      amount,
      kind: paymentKind(description),
    });
  }
  return { payments, received, receivedTotal, skipped };
}

/**
 * Splits "IBFT TO CHAAYE KHANA REF 88213 1,250.00 DR 45,300.00" into the description (up to the
 * last word) and the money columns after it. Reference numbers are not money: once a row has
 * amounts with decimals, bare whole numbers among them are dropped.
 */
export function splitRow(rest) {
  const line = repairNumbers(rest);
  let cut = 0;
  for (const m of line.matchAll(/[A-Za-z][A-Za-z'&.]*/g)) if (!/^(dr|cr|pkr|rs\.?)$/i.test(m[0])) cut = m.index + m[0].length;
  let amounts = amountsIn(line.slice(cut)).filter((a) => !looksLikeId(a));
  if (amounts.some((a) => a.decimals)) amounts = amounts.filter((a) => a.decimals || a.grouped);
  return { description: line.slice(0, cut).replace(/[|]/g, " ").replace(/\s+/g, " ").trim(), amounts, marks: line.slice(cut) };
}