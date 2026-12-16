import Anthropic from "@anthropic-ai/sdk";
import { CATEGORY_NAMES } from "../lib/categories.js";
import { claudeClient } from "./userKey.js";

// Claude is optional. With an Anthropic API key (the visitor's own, or
// ANTHROPIC_API_KEY on the server) it cleans up messy OCR text into structured
// receipt fields and parses harder questions into the same query spec the rule
// parser produces. Without one, Spendlens uses rules only.
const MODEL = "claude-opus-5-5";

async function structured({ system, prompt, schema, key }) {
  const client = claudeClient(key);
  if (!client) return null;
  try {
    const response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 4000,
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
    system: "You read OCR text from shop receipts (mostly Pakistan, amounts in PKR). OCR text is noisy; correct obvious character errors. Never invent values that are not supported by the text.",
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
