// Finding money in noisy OCR text.
//
// OCR rarely reads "11,135.00" cleanly: it gives "11, 135.00", "11 ,135", "11.135.00",
// "11,135,00" or "1l,135". Reading only the last group of digits turns Rs 11,135 into Rs 135,
// so every line is repaired before amounts are picked out of it.

/** Repairs the common ways OCR breaks numbers, so "11, 135.00" reads as "11,135.00". */
export function repairNumbers(line) {
  return (
    String(line)
      // Letters that OCR swaps for digits inside numbers: O/o -> 0, l/I -> 1.
      // Only whole number-like tokens ("12,5OO", "1l,135"), never a word that follows a number.
      .replace(/\b\d[\d,.]*[oOlI|][\d,.oOlI|]*\b/g, (run) => run.replace(/[oO]/g, "0").replace(/[lI|]/g, "1"))
      // A space on either side of a thousands comma: "11, 135" / "11 ,135" / "11 , 135".
      .replace(/(\d)\s*,\s*(\d{3})(?!\d)/g, "$1,$2")
      // A dot used as the thousands separator before the decimals: "11.135.00" -> "11,135.00".
      .replace(/(\d)\.(\d{3})(?=[.,]\d{2}(?!\d))/g, "$1,$2")
      // A comma used for the decimals after a thousands group: "11,135,00" -> "11,135.00".
      .replace(/(\d,\d{3}),(\d{2})(?!\d)/g, "$1.$2")
      // A space as the thousands separator right after a currency mark: "Rs 11 135".
      .replace(/((?:rs\.?|pkr)\s*)(\d{1,3}) (\d{3})(?!\d)/gi, "$1$2,$3")
  );
}

// Lakh grouping ("1,25,000") first, then thousands ("125,000"), then plain digits.
const MONEY = /(?<![\d.])(\d{1,2}(?:,\d{2})+,\d{3}|\d{1,3}(?:,\d{3})+|\d+)(\.\d{1,2})?(?![\d])/g;

/** Every amount on a line, in order, after repairs. "PKR 11, 135.00 fee 25" -> [11135, 25]. */
export function amountsIn(line) {
  const out = [];
  for (const m of repairNumbers(line).matchAll(MONEY)) {
    const n = Number(m[1].replace(/,/g, "") + (m[2] ?? ""));
    if (Number.isFinite(n)) out.push({ value: n, text: m[0], index: m.index, decimals: Boolean(m[2]), grouped: m[1].includes(",") });
  }
  return out;
}

/** The first amount in a string, or null. */
export function parseAmount(s) {
  return amountsIn(s)[0]?.value ?? null;
}

/** True when a number is probably an id rather than money: long runs of digits with no grouping or decimals. */
export const looksLikeId = (a) => !a.grouped && !a.decimals && String(a.value).length >= 7;
