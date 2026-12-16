import mongoose from "mongoose";
import { CATEGORY_NAMES } from "./lib/categories.js";

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    budgets: { type: Map, of: Number, default: {} },
  },
  { timestamps: true },
);

const expenseSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    merchant: { type: String, required: true, trim: true, maxlength: 80 },
    amount: { type: Number, required: true, min: 0 },
    date: { type: Date, required: true },
    category: { type: String, enum: CATEGORY_NAMES, required: true },
    note: { type: String, maxlength: 200 },
    items: [{ _id: false, name: String, amount: Number, qty: Number }],
    source: { type: String, enum: ["manual", "receipt", "statement", "seed"], default: "manual" },
    categorizedBy: String,
    ocrConfidence: Number,
  },
  { timestamps: true },
);
// Most queries filter by user and a date range.
expenseSchema.index({ user: 1, date: -1 });
expenseSchema.index({ user: 1, category: 1, date: -1 });

const merchantRuleSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  merchant: { type: String, required: true },
  category: { type: String, enum: CATEGORY_NAMES, required: true },
});
merchantRuleSchema.index({ user: 1, merchant: 1 }, { unique: true });

export const User = mongoose.model("User", userSchema);
export const Expense = mongoose.model("Expense", expenseSchema);
export const MerchantRule = mongoose.model("MerchantRule", merchantRuleSchema);
