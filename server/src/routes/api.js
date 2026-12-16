import express from "express";
import mongoose from "mongoose";
import multer from "multer";
import { z } from "zod";
import { Expense, User } from "../models.js";
import { CATEGORIES, CATEGORY_NAMES } from "../lib/categories.js";
import { parseReceipt } from "../lib/receipt.js";
import { QuerySpec, buildPipeline, describeAnswer, parseQuestion } from "../lib/nlq.js";
import { budgetStatus, findAnomalies, findRecurring } from "../lib/insights.js";
import { categorize, learn } from "../ai/categorize.js";
import { recognize } from "../ai/ocr.js";
import { extractReceipt, parseQuestionWithClaude } from "../ai/claude.js";
import { addKeyRoutes, claudeAvailable, serverHasKey, userKey } from "../ai/userKey.js";
import { requireAuth } from "./auth.js";

const router = express.Router();
router.use(requireAuth);
router.use(userKey);
addKeyRoutes(router);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => cb(null, /^image\/(png|jpe?g|webp|bmp)$/.test(file.mimetype)),
});

const uid = (req) => new mongoose.Types.ObjectId(req.userId);
const monthRange = (key) => {
  const [y, m] = key.split("-").map(Number);
  return { from: new Date(Date.UTC(y, m - 1, 1)), to: new Date(Date.UTC(y, m, 1)) };
};
const currentMonth = () => new Date().toISOString().slice(0, 7);
const monthKey = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);

router.get("/meta", (req, res) => res.json({ categories: CATEGORIES.map(({ name, color }) => ({ name, color })), claude: claudeAvailable(req.anthropicKey), serverKey: serverHasKey }));

// ---------- expenses ----------
router.get("/expenses", async (req, res) => {
  const filter = { user: uid(req) };
  const month = monthKey.safeParse(req.query.month);
  if (month.success) {
    const { from, to } = monthRange(month.data);
    filter.date = { $gte: from, $lt: to };
  }
  if (CATEGORY_NAMES.includes(req.query.category)) filter.category = req.query.category;
  const rows = await Expense.find(filter).sort({ date: -1, createdAt: -1 }).limit(500).lean();
  res.json(rows);
});

const expenseInput = z.object({
  merchant: z.string().trim().min(1).max(80),
  amount: z.number().positive().max(100_000_000),
  date: z.coerce.date(),
  category: z.enum(CATEGORY_NAMES).optional(),
  note: z.string().max(200).optional(),
  items: z.array(z.object({ name: z.string().max(80), amount: z.number().nonnegative(), qty: z.number().positive().default(1) })).max(50).optional(),
  source: z.enum(["manual", "receipt"]).default("manual"),
  ocrConfidence: z.number().optional(),
});

router.post("/expenses", async (req, res) => {
  const parsed = expenseInput.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Check the merchant, amount and date." });
  const data = parsed.data;
  let categorizedBy = "you";
  if (!data.category) {
    const c = await categorize(req.userId, data.merchant, data.items);
    data.category = c.category;
    categorizedBy = c.method;
  }
  const expense = await Expense.create({ ...data, user: req.userId, categorizedBy });
  res.status(201).json(expense);
});

router.patch("/expenses/:id", async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: "Not found." });
  const parsed = expenseInput.partial().safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid update." });
  const expense = await Expense.findOne({ _id: req.params.id, user: req.userId });
  if (!expense) return res.status(404).json({ error: "Not found." });
  const changedCategory = parsed.data.category && parsed.data.category !== expense.category;
  Object.assign(expense, parsed.data);
  if (changedCategory) {
    expense.categorizedBy = "you";
    // Learn from the correction and apply it to this merchant's other expenses.
    await learn(req.userId, expense.merchant, expense.category);
  }
  await expense.save();
  let relabelled = 0;
  if (changedCategory) {
    const r = await Expense.updateMany(
      { user: req.userId, merchant: expense.merchant, _id: { $ne: expense._id }, categorizedBy: { $ne: "you" } },
      { $set: { category: expense.category, categorizedBy: "learned" } },
    );
    relabelled = r.modifiedCount;
  }
  res.json({ expense, relabelled });
});

router.delete("/expenses/:id", async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: "Not found." });
  await Expense.deleteOne({ _id: req.params.id, user: req.userId });
  res.status(204).end();
});

// ---------- receipts ----------
router.post("/receipts/scan", upload.single("receipt"), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "Upload a PNG, JPG or WebP image of a receipt." });
  const started = Date.now();
  const { text, confidence } = await recognize(req.file.buffer);
  const rules = parseReceipt(text);
  let fields = { ...rules, date: rules.date?.toISOString().slice(0, 10) ?? null };
  let parsedBy = "rules";
  if (claudeAvailable(req.anthropicKey) && (confidence < 85 || !rules.total || !rules.merchant)) {
    const ai = await extractReceipt(text, new Date().toISOString().slice(0, 10), req.anthropicKey);
    if (ai?.total) {
      fields = { ...fields, ...ai, currency: rules.currency };
      parsedBy = "claude";
    }
  }
  const category = await categorize(req.userId, fields.merchant ?? "", fields.items ?? []);
  res.json({
    draft: {
      merchant: fields.merchant ?? "",
      amount: fields.total ?? 0,
      date: fields.date ?? new Date().toISOString().slice(0, 10),
      items: fields.items ?? [],
      category: category.category,
    },
    category,
    ocr: { text, confidence, ms: Date.now() - started },
    parsedBy,
  });
});

// ---------- summary ----------
router.get("/summary", async (req, res) => {
  const key = monthKey.safeParse(req.query.month).success ? req.query.month : currentMonth();
  const { from, to } = monthRange(key);
  const prev = monthRange(new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() - 1, 1)).toISOString().slice(0, 7));
  const user = await User.findById(req.userId);
  const historyFrom = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() - 5, 1));

  const [byCategory, daily, prevTotal, history] = await Promise.all([
    Expense.aggregate([
      { $match: { user: uid(req), date: { $gte: from, $lt: to } } },
      { $group: { _id: "$category", total: { $sum: "$amount" }, count: { $sum: 1 } } },
      { $sort: { total: -1 } },
    ]),
    Expense.aggregate([
      { $match: { user: uid(req), date: { $gte: from, $lt: to } } },
      { $group: { _id: { $dayOfMonth: "$date" }, total: { $sum: "$amount" } } },
      { $sort: { _id: 1 } },
    ]),
    Expense.aggregate([{ $match: { user: uid(req), date: { $gte: prev.from, $lt: prev.to } } }, { $group: { _id: null, total: { $sum: "$amount" } } }]),
    Expense.find({ user: uid(req), date: { $gte: historyFrom, $lt: to } }).select("merchant amount date category").lean(),
  ]);

  const total = byCategory.reduce((s, c) => s + c.total, 0);
  const count = byCategory.reduce((s, c) => s + c.count, 0);
  const spent = Object.fromEntries(byCategory.map((c) => [c._id, c.total]));
  const anomalies = findAnomalies(history).filter((e) => e.date >= from && e.date < to).slice(0, 4);
  res.json({
    month: key,
    total,
    count,
    previousTotal: prevTotal[0]?.total ?? 0,
    byCategory: byCategory.map((c) => ({ category: c._id, total: c.total, count: c.count })),
    daily: daily.map((d) => ({ day: d._id, total: d.total })),
    budgets: budgetStatus(spent, Object.fromEntries(user.budgets ?? []), new Date(), key),
    anomalies,
    recurring: findRecurring(history).slice(0, 6),
  });
});

router.put("/budgets", async (req, res) => {
  const parsed = z.record(z.enum(CATEGORY_NAMES), z.number().min(0).max(10_000_000)).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Budgets must be amounts per category." });
  const user = await User.findById(req.userId);
  for (const [k, v] of Object.entries(parsed.data)) user.budgets.set(k, v);
  await user.save();
  res.json(Object.fromEntries(user.budgets));
});

// ---------- ask ----------
router.post("/ask", async (req, res) => {
  const question = z.string().trim().min(3).max(300).safeParse(req.body?.question);
  if (!question.success) return res.status(400).json({ error: "Ask a question about your spending." });
  const merchants = await Expense.distinct("merchant", { user: uid(req) });
  const now = new Date();

  let spec = parseQuestion(question.data, { now, merchants });
  let parsedBy = "rules";
  const ruleFoundLittle = !spec.category && !spec.merchant && !spec.from && spec.groupBy === "none";
  if (claudeAvailable(req.anthropicKey) && ruleFoundLittle) {
    const ai = await parseQuestionWithClaude(question.data, { today: now.toISOString().slice(0, 10), merchants, key: req.anthropicKey });
    const checked = ai && QuerySpec.safeParse(ai);
    if (checked?.success) {
      spec = checked.data;
      parsedBy = "claude";
    }
  }
  const pipeline = buildPipeline(spec, uid(req));
  const rows = await Expense.aggregate(pipeline);
  res.json({ question: question.data, answer: describeAnswer(spec, rows), spec, pipeline: redact(pipeline), rows, parsedBy });
});

// The pipeline is shown in the UI for transparency; the user id is replaced with a placeholder.
function redact(pipeline) {
  return JSON.parse(JSON.stringify(pipeline, (k, v) => (k === "user" ? "<you>" : v)));
}

export default router;
