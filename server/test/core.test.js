import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { parseAmount, parseDate, parseReceipt } from "../src/lib/receipt.js";
import { buildPipeline, describeAnswer, parsePeriod, parseQuestion } from "../src/lib/nlq.js";
import { budgetStatus, findAnomalies, findRecurring } from "../src/lib/insights.js";
import { categoryFromRules, normaliseMerchant } from "../src/lib/categories.js";
import { looksLikeStatement, parseStatement } from "../src/lib/statement.js";

const NOW = new Date("2026-12-16T10:00:00Z");

test("amounts parse with commas, currency and OCR letter-O noise", () => {
  assert.equal(parseAmount("Rs. 1,250.00"), 1250);
  assert.equal(parseAmount("PKR 12,5OO"), 12500);
  assert.equal(parseAmount("total 349"), 349);
});

test("dates parse day-first and with month names", () => {
  assert.equal(parseDate("Date: 05/12/2026", NOW).toISOString().slice(0, 10), "2026-12-05");
  assert.equal(parseDate("2026-11-30 18:22", NOW).toISOString().slice(0, 10), "2026-11-30");
  assert.equal(parseDate("14 Nov 2026", NOW).toISOString().slice(0, 10), "2026-11-14");
  assert.equal(parseDate("Dec 3, 2026", NOW).toISOString().slice(0, 10), "2026-12-03");
  assert.equal(parseDate("01/01/2031", NOW), null, "future dates are rejected");
});

test("a typical receipt is parsed into merchant, date, total and items", () => {
  const text = `IMTIAZ SUPER MARKET
G-11 Markaz, Islamabad
NTN 1234567-8
Date: 12/12/2026  Time 18:40
2 x Milk 1L          560.00
Bread Large          220.00
Eggs Dozen           420.00
Basmati Rice 5kg    2,150.00
Sub Total           3,350.00
GST 0%                 0.00
Grand Total         3,350.00
Cash                5,000.00
Change              1,650.00
Thank you for shopping`;
  const r = parseReceipt(text, NOW);
  assert.equal(r.merchant, "Imtiaz Super Market");
  assert.equal(r.date.toISOString().slice(0, 10), "2026-12-12");
  assert.equal(r.total, 3350);
  assert.deepEqual(
    r.items.map((i) => [i.name, i.amount, i.qty]),
    [["Milk 1L", 560, 2], ["Bread Large", 220, 1], ["Eggs Dozen", 420, 1], ["Basmati Rice 5kg", 2150, 1]],
  );
});

test("header lines are not mistaken for items and OCR zero-for-O is repaired", () => {
  const r = parseReceipt("GLORIA JEAN'S COFFEES\nSTRN 3277876152431\nOrder 2217 Table 4\nInvoice 77810\nCooking 0il 3L   1,890.00\nGrand Total   1,890.00", NOW);
  assert.equal(r.merchant, "Gloria Jean's Coffees");
  assert.deepEqual(r.items.map((i) => i.name), ["Cooking Oil 3L"]);
});

test("answers read naturally", () => {
  const spec = parseQuestion("How many Careem rides this month?", { now: NOW, merchants: ["Careem"] });
  assert.equal(describeAnswer(spec, [{ _id: null, value: 6, count: 6 }]), "You made 6 purchases at Careem this month.");
});

test("known merchants map to categories", () => {
  assert.equal(categoryFromRules("Careem Ride"), "Transport");
  assert.equal(categoryFromRules("Gloria Jean's Coffees"), "Food & Dining");
  assert.equal(categoryFromRules("NETFLIX.COM"), "Subscriptions");
  assert.equal(categoryFromRules("Faisal Movers bus ticket"), "Transport");
  assert.equal(normaliseMerchant("Imtiaz Super Market (Pvt) Ltd."), "imtiaz super market");
});

test("date phrases resolve relative to today", () => {
  assert.deepEqual(parsePeriod("last month", NOW), { from: "2026-11-01", to: "2026-12-01", label: "last month" });
  assert.deepEqual(parsePeriod("in october", NOW), { from: "2026-10-01", to: "2026-11-01", label: "October 2026" });
  assert.equal(parsePeriod("this week", NOW).from, "2026-12-14");
  assert.equal(parsePeriod("last 3 months", NOW).from, "2026-10-01");
});

test("questions become validated query specs", () => {
  const merchants = ["Foodpanda", "Careem", "Imtiaz Super Market"];
  const a = parseQuestion("How much did I spend on eating out last month?", { now: NOW, merchants });
  assert.equal(a.metric, "sum");
  assert.equal(a.category, "Food & Dining");
  assert.equal(a.from, "2026-11-01");

  const b = parseQuestion("How many Careem rides this month?", { now: NOW, merchants });
  assert.equal(b.metric, "count");
  assert.equal(b.merchant, "Careem");

  const c = parseQuestion("Spending by category since September", { now: NOW, merchants });
  assert.equal(c.groupBy, "category");
  assert.equal(c.from, "2026-09-01");

  const d = parseQuestion("What were my top 3 purchases over 5k?", { now: NOW, merchants });
  assert.equal(d.metric, "max");
  assert.equal(d.limit, 3);
  assert.equal(d.minAmount, 5000);
});

test("pipelines are always scoped to the user and escape merchant names", () => {
  const user = new mongoose.Types.ObjectId();
  const spec = parseQuestion("total at Foodpanda per month", { now: NOW, merchants: ["Foodpanda"] });
  const p = buildPipeline({ ...spec, merchant: "Foo.(bar)" }, user);
  assert.equal(p[0].$match.user, user);
  assert.equal(p[0].$match.merchant.$regex, "^Foo\\.\\(bar\\)$");
  assert.ok(p.some((s) => s.$group));
  assert.match(describeAnswer(spec, [{ _id: "2026-11", value: 5000, count: 3 }]), /Rs 5,000/);
});

test("anomalies use median and MAD per category", () => {
  const base = [1500, 1700, 1600, 1800, 1550, 1650].map((amount, i) => ({ merchant: "Foodpanda", category: "Food & Dining", amount, date: new Date(2026, 10, i + 1) }));
  const spike = { merchant: "Foodpanda", category: "Food & Dining", amount: 9800, date: new Date(2026, 11, 10) };
  const found = findAnomalies([...base, spike]);
  assert.equal(found.length, 1);
  assert.equal(found[0].amount, 9800);
  // A merchant that is always expensive is not an anomaly within a cheap category.
  const rides = Array.from({ length: 12 }, (_, i) => ({ merchant: "Careem", category: "Transport", amount: 600 + i * 10, date: new Date(2026, 10, i + 1) }));
  const fuel = Array.from({ length: 6 }, (_, i) => ({ merchant: "PSO", category: "Transport", amount: 5000 + i * 100, date: new Date(2026, 10, i + 2) }));
  assert.equal(findAnomalies([...rides, ...fuel]).length, 0);
});

test("monthly subscriptions are detected with the next due date", () => {
  const months = [8, 9, 10, 11].map((m) => ({ merchant: "Netflix", category: "Subscriptions", amount: 1100, date: new Date(Date.UTC(2026, m, 12)) }));
  const noise = [3, 9, 30, 41].map((d) => ({ merchant: "Careem", category: "Transport", amount: 600, date: new Date(Date.UTC(2026, 10, 1) + d * 86400000) }));
  const r = findRecurring([...months, ...noise], NOW);
  assert.equal(r.length, 1);
  assert.equal(r[0].merchant, "Netflix");
  assert.equal(r[0].nextDate.toISOString().slice(0, 10), "2027-01-12");
});

test("budget status projects month-end spend", () => {
  const [food] = budgetStatus({ "Food & Dining": 16000 }, { "Food & Dining": 22000 }, NOW, "2026-12");
  assert.equal(food.status, "at-risk"); // 16k in 16 days -> 31k projected
  assert.equal(food.projected, 31000);
  const [bills] = budgetStatus({ "Bills & Utilities": 16000 }, { "Bills & Utilities": 20000 }, NOW, "2026-12");
  assert.equal(bills.status, "ok", "monthly bills are not extrapolated");
});

test("amounts keep their thousands even when OCR breaks the separator", () => {
  for (const s of ["Rs. 11,135", "PKR 11, 135.00", "11 ,135", "11,135,00", "1l,135"]) assert.equal(parseAmount(s), 11135, s);
  assert.equal(parseAmount("Rs 1,25,000"), 125000);
});

test("a bank transfer receipt gives the recipient and the full amount", () => {
  const r = parseReceipt(`Transfer Successful\nAmount\nPKR 11, 135.00\nTo\nCHAAYE KHANA\nAccount 0112 3456 7890\nTransaction ID 302918274615\nDate 14 Dec 2026 07:42 PM\nFee PKR 0.00`, NOW);
  assert.equal(r.kind, "transfer");
  assert.equal(r.total, 11135);
  assert.equal(r.merchant, "Chaaye Khana");
  assert.deepEqual(r.items, []);
});

test("bank statements keep only money going out, with who it went to", () => {
  const text = `Account Statement
01/12/2026 Opening Balance 60,000.00
02/12/2026 IBFT TO CHAAYE KHANA REF 88213 1,250.00 58,750.00
03/12/2026 SALARY CREDIT ACME PVT LTD 150,000.00 208,750.00
05/12/2026 RAAST P2P TO ALI RAZA 11,135.00 197,615.00
07/12/2026 IBFT FROM SANA MALIK 5,000.00 202,615.00
08/12/2026 FUNDS TRANSFER TO JAZZCASH - HAMZA 2,000.00 200,615.00`;
  assert.ok(looksLikeStatement(text));
  const s = parseStatement(text, NOW);
  assert.deepEqual(s.payments.map((p) => [p.payee, p.amount]), [["Chaaye Khana", 1250], ["Ali Raza", 11135], ["Hamza", 2000]]);
  assert.equal(s.received, 2);
  // Without a balance column, Dr/Cr marks and words decide.
  const s2 = parseStatement(`14-Dec-26 Sent to Chaye Wala 450 Dr\n14-Dec-26 Received from Usman 3,000 Cr\n15-Dec-26 Paid to Daraz 2,999 Dr`, NOW);
  assert.deepEqual(s2.payments.map((p) => p.payee), ["Chaye Wala", "Daraz"]);
});

test("payees named after food places are Food & Dining; people and wallets are not", () => {
  assert.equal(categoryFromRules("Chaaye Khana"), "Food & Dining");
  assert.equal(categoryFromRules("Kabul Dhaba"), "Food & Dining");
  assert.equal(categoryFromRules("Ali Raza"), null);
  assert.equal(categoryFromRules("JazzCash"), null);
  assert.equal(categoryFromRules("Dinesh"), null);
});