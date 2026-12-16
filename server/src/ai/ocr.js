import path from "node:path";
import fs from "node:fs";
import { createWorker } from "tesseract.js";

// One Tesseract worker is created lazily and reused. Language data is
// downloaded on first use and cached under .cache/tesseract.
const cachePath = path.resolve(".cache/tesseract");
fs.mkdirSync(cachePath, { recursive: true });

let workerPromise = null;
function getWorker() {
  workerPromise ??= createWorker("eng", 1, { cachePath });
  return workerPromise;
}

// Recognition is CPU-heavy; run one image at a time.
let queue = Promise.resolve();

/** Runs OCR on an image buffer. Returns the text and Tesseract's mean confidence (0-100). */
export function recognize(buffer) {
  const job = queue.then(async () => {
    const worker = await getWorker();
    const { data } = await worker.recognize(buffer);
    return { text: data.text, confidence: Math.round(data.confidence) };
  });
  queue = job.catch(() => {});
  return job;
}

export async function shutdownOcr() {
  if (workerPromise) await (await workerPromise).terminate();
}
