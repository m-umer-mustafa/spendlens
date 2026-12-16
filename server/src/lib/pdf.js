import { extractTextItems } from "unpdf";

/**
 * Text of a PDF (bank statements are usually PDFs with a text layer), rebuilt line by line from
 * each word's position so table cells stay apart: "02/12/2026  IBFT TO ALI  1,250.00  58,750.00".
 * Returns "" for a scanned PDF that has no text inside.
 */
export async function pdfText(buffer) {
  const { items } = await extractTextItems(new Uint8Array(buffer));
  const pages = [];
  for (const page of items) {
    const lines = [];
    // Top of the page first (PDF y grows upwards), then left to right.
    const sorted = page.filter((i) => i.str.trim()).sort((a, b) => b.y - a.y || a.x - b.x);
    for (const item of sorted) {
      const tolerance = Math.max(2, (item.fontSize || 10) * 0.45);
      const line = lines.find((l) => Math.abs(l.y - item.y) <= tolerance);
      if (line) line.items.push(item);
      else lines.push({ y: item.y, items: [item] });
    }
    pages.push(
      lines
        .sort((a, b) => b.y - a.y)
        .map((l) =>
          l.items
            .sort((a, b) => a.x - b.x)
            .map((i) => i.str.trim())
            .join("  "),
        )
        .join("\n"),
    );
  }
  return pages.join("\n").trim();
}
