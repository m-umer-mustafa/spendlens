import Anthropic from "@anthropic-ai/sdk";
import { CATEGORY_NAMES } from "../lib/categories.js";
import { claudeClient } from "./userKey.js";

// Claude is optional. With an Anthropic API key (the visitor's own, or
// ANTHROPIC_API_KEY on the server) it cleans up messy OCR text into structured
// receipt fields and parses harder questions into the same query spec the rule
// parser produces. Without one, Spendlens uses rules only.
const MODEL = "claude-opus-5-5";

async function structured({ system, prompt, schema, key, maxTokens = 4000 }) {
  const client = claudeClient(key);
  if (!client) return null;
  try {
    const response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: maxTokens,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low", format: { type: "json_schema", schema } },
      system,
      messages: [{ role: "user", content: prompt }],
    });
    if (response.stop_reason === "refusal") return null;
    const text = response.content.find((b) => b.type === "text")?.text;
    return text ? JSON.parse(text) : null;
  } catch (error) {
    if (error instanceof Anthropic.APIError) console.warn(`[claude] API error ${error.status}`);
    else console.warn("[claude] request failed:", error.message);
    return null;
  }
}

const nullable = (type) => ({ anyOf: [{ type }, { type: "null" }] });

/** Extracts receipt fields from OCR text. Returns null if Claude is off or fails. */
export function extractReceipt(ocrText, today, key) {
  return structured({
    key,
    system:
      "You read OCR text from shop receipts and bank transfer receipts (mostly Pakistan, amounts in PKR). OCR text is noisy; correct obvious character errors. Amounts use thousands separators, sometimes broken by OCR: \"11, 135.00\" and \"11 ,135\" are 11135, never 135. For a transfer receipt the merchant is the person or business the money was sent to, and there are no line items. Never invent values that are not supported by the text.",
    prompt: `Today is ${today}. Extract the merchant name, purchase date (YYYY-MM-DD), grand total and line items.\n\nOCR text:\n${ocrText.slice(0, 6000)}`,
    schema: {
      type: "object",
      properties: {
        merchant: nullable("string"),
        date: nullable("string"),
        total: nullable("number"),
        items: {
          type: "array",
          items: {
            type: "object",
            properties: { name: { type: "string" }, amount: { type: "number" }, qty: { type: "number" } },
            required: ["name", "amount", "qty"],
            additionalProperties: false,
          },
        },
      },
      required: ["merchant", "date", "total", "items"],
      additionalProperties: false,
    },
  });
}

/**
 * Reads the payments in a bank statement. Each row says whether money went out or came in, so
 * the caller can keep only spending. Returns null if Claude is off or fails.
 */
export function extractStatement(text, today, key) {
  return structured({
    key,
    system: `You read bank statements (mostly Pakistan, amounts in PKR) from OCR or PDF text. List every transaction row. direction is "out" for money that left the account (debits, transfers sent, card purchases, bill payments, withdrawals, charges) and "in" for money received (credits, salary, transfers received, refunds). Use the running balance to decide when the columns are unclear. payee is who received the money: a person or business name, without account numbers or references. Amounts use thousands separators: "11,135.00" is 11135. category is your best guess from the payee name (a cafe, dhaba or "Chaaye Khana" is Food & Dining); use "Online Transactions" for money sent to a person or an account whose purpose is unclear. Never invent rows.`,
    maxTokens: 12000,
    prompt: `Today is ${today}. Categories: ${CATEGORY_NAMES.join(", ")}.\n\nStatement text:\n${text.slice(0, 12000)}`,
    schema: {
      type: "object",
      properties: {
        transactions: {
          type: "array",
          items: {
            type: "object",
            properties: {
              date: { type: "string" },
              description: { type: "string" },
              payee: { type: "string" },
              amount: { type: "number" },
              direction: { type: "string", enum: ["out", "in"] },
              category: { type: "string", enum: CATEGORY_NAMES },
            },
            required: ["date", "description", "payee", "amount", "direction", "category"],
            additionalProperties: false,
          },
        },
      },
      required: ["transactions"],
      additionalProperties: false,
    },
  });
}

/** Parses a spending question into a query spec (validated again by the caller). */
export function parseQuestionWithClaude(question, { today, merchants, key }) {
  return structured({
    key,
    system:
      "You translate questions about personal spending into a query spec. Use null for anything the question does not mention. Dates are ISO (YYYY-MM-DD); `to` is exclusive. periodLabel is a short human label such as 'last month' or 'November 2026'.",
    prompt: `Today is ${today}. Known merchants: ${merchants.slice(0, 80).join(", ")}.\nQuestion: ${question}`,
    schema: {
      type: "object",
      properties: {
        metric: { type: "string", enum: ["sum", "count", "avg", "max", "list"] },
        groupBy: { type: "string", enum: ["none", "category", "merchant", "month", "day"] },
        category: { anyOf: [{ type: "string", enum: CATEGORY_NAMES }, { type: "null" }] },
        merchant: nullable("string"),
        from: nullable("string"),
        to: nullable("string"),
        minAmount: nullable("number"),
        limit: { type: "integer" },
        periodLabel: nullable("string"),
      },
      required: ["metric", "groupBy", "category", "merchant", "from", "to", "minAmount", "limit", "periodLabel"],
      additionalProperties: false,
    },
  });
}
