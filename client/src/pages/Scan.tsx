import { useRef, useState, type DragEvent } from "react";
import { useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "motion/react";
import { api, rs, type ScanResult } from "../lib/api";
import { useApp } from "../lib/store";
import { toast } from "../components/ui";

const SAMPLES = [
  ["imtiaz.png", "Supermarket"],
  ["gloria-jeans.png", "Coffee shop"],
  ["dwatson.png", "Pharmacy"],
];

export default function Scan() {
  const { categories, colorOf } = useApp();
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [result, setResult] = useState<ScanResult | null>(null);
  const [draft, setDraft] = useState<ScanResult["draft"] | null>(null);
  const [showText, setShowText] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  async function scan(file: Blob) {
    setError(null);
    setResult(null);
    setDraft(null);
    setPreview(URL.createObjectURL(file));
    setScanning(true);
    try {
      const r = await api.scan(file);
      setResult(r);
      setDraft(r.draft);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setScanning(false);
    }
  }
  const loadSample = async (f: string) => scan(await fetch(`/samples/${f}`).then((r) => r.blob()));
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const f = e.dataTransfer.files[0];
    if (f) scan(f);
  };

  async function save() {
    if (!draft || !result) return;
    await api.addExpense({ ...draft, amount: Number(draft.amount), source: "receipt", ocrConfidence: result.ocr.confidence });
    toast(`Saved ${draft.merchant}, ${rs(draft.amount)} under ${draft.category}.`);
    navigate("/expenses");
  }

  return (
    <div className="grid gap-8 lg:grid-cols-2">
      <section className="space-y-4">
        <h1 className="font-display text-3xl">Scan a receipt</h1>
        <p className="max-w-md">Drop a photo of a receipt. Spendlens reads it with OCR, pulls out the shop, date, total and items, and suggests a category.</p>
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          onClick={() => input.current?.click()}
          className={`brut relative grid min-h-[26rem] cursor-pointer place-items-center overflow-hidden transition-colors ${dragging ? "bg-lemon" : "bg-white"}`}
        >
          <input ref={input} type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && scan(e.target.files[0])} />
          {preview ? (
            <div className="relative max-h-[30rem] p-4">
              <img src={preview} alt="Receipt" className="max-h-[28rem] rounded border-2 border-ink" />
              {scanning && (
                <>
                  <motion.div className="absolute inset-x-4 h-1.5 bg-tangerine shadow-[0_0_24px_6px_rgba(255,159,67,0.7)]" initial={{ top: "6%" }} animate={{ top: ["6%", "92%", "6%"] }} transition={{ duration: 2.2, repeat: Infinity, ease: "easeInOut" }} />
                  <div className="absolute inset-4 bg-tangerine/10" />
                </>
              )}
            </div>
          ) : (
            <div className="text-center">
              <motion.div animate={{ y: [0, -8, 0] }} transition={{ duration: 2.4, repeat: Infinity }} className="mx-auto mb-4 grid h-20 w-16 place-items-center rounded-md border-[2.5px] border-ink bg-cream font-mono text-xs">
                Rs
              </motion.div>
              <p className="font-bold">Drop a receipt here or click to choose</p>
              <p className="text-sm">PNG, JPG or WebP up to 8 MB</p>
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-bold">No receipt handy? Try one:</span>
          {SAMPLES.map(([f, label]) => (
            <button key={f} onClick={() => loadSample(f)} className="btn bg-white px-3 py-1 text-xs" disabled={scanning}>
              {label}
            </button>
          ))}
        </div>
      </section>

      <section className="pt-2 lg:pt-14">
        <AnimatePresence mode="wait">
          {scanning && (
            <motion.div key="reading" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="brut bg-lemon p-6 font-mono">
              Reading receipt
              <motion.span animate={{ opacity: [0, 1, 0] }} transition={{ repeat: Infinity, duration: 1.2 }}>
                ...
              </motion.span>
            </motion.div>
          )}
          {error && (
            <motion.p key="err" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="brut bg-red/30 p-4 font-semibold">
              {error}
            </motion.p>
          )}
          {draft && result && (
            <motion.div key="result" initial={{ clipPath: "inset(0 0 100% 0)" }} animate={{ clipPath: "inset(0 0 -10% 0)" }} transition={{ duration: 0.9, ease: [0.65, 0, 0.35, 1] }}>
              <div className="receipt relative mx-auto max-w-md px-6 pb-8 pt-6 text-sm">
                <p className="text-center text-xs">SPENDLENS · READ IN {(result.ocr.ms / 1000).toFixed(1)}s · OCR {result.ocr.confidence}%</p>
                <div className="my-3 border-t-2 border-dashed border-ink" />
                <label className="block">
                  <span className="text-[11px] uppercase">Merchant</span>
                  <input className="w-full border-b-2 border-ink bg-transparent text-lg font-bold outline-none" value={draft.merchant} onChange={(e) => setDraft({ ...draft, merchant: e.target.value })} />
                </label>
                <div className="mt-3 grid grid-cols-2 gap-4">
                  <label>
                    <span className="text-[11px] uppercase">Date</span>
                    <input type="date" className="w-full border-b-2 border-ink bg-transparent outline-none" value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} />
                  </label>
                  <label>
                    <span className="text-[11px] uppercase">Category</span>
                    <select className="w-full rounded border-2 border-ink px-1 font-bold" style={{ background: colorOf(draft.category) }} value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })}>
                      {categories.map((c) => (
                        <option key={c.name}>{c.name}</option>
                      ))}
                    </select>
                  </label>
                </div>
                <p className="mt-1 text-right text-[11px]">
                  suggested by {result.category.method} ({Math.round(result.category.confidence * 100)}%)
                </p>
                <div className="my-3 border-t-2 border-dashed border-ink" />
                <ul className="space-y-1">
                  {draft.items.map((it, i) => (
                    <motion.li key={i} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.5 + i * 0.07 }} className="flex justify-between gap-3">
                      <span className="truncate">
                        {it.qty > 1 ? `${it.qty} x ` : ""}
                        {it.name}
                      </span>
                      <span>{it.amount.toLocaleString("en-US")}</span>
                    </motion.li>
                  ))}
                </ul>
                <div className="my-3 border-t-2 border-dashed border-ink" />
                <label className="flex items-center justify-between text-lg font-bold">
                  <span>TOTAL Rs</span>
                  <input type="number" className="w-36 border-b-2 border-ink bg-transparent text-right outline-none" value={draft.amount} onChange={(e) => setDraft({ ...draft, amount: Number(e.target.value) })} />
                </label>
                <p className="mt-2 text-[11px]">Fields parsed by {result.parsedBy === "claude" ? "Claude" : "rules"}. Edit anything that looks wrong.</p>
              </div>
              <div className="mx-auto mt-8 flex max-w-md gap-3">
                <button onClick={save} className="btn flex-1 bg-mint py-3">
                  Save expense
                </button>
                <button onClick={() => setShowText((s) => !s)} className="btn bg-white px-4 text-sm">
                  {showText ? "Hide" : "Show"} OCR text
                </button>
              </div>
              {showText && <pre className="brut mx-auto mt-4 max-h-64 max-w-md overflow-auto p-4 font-mono text-xs">{result.ocr.text}</pre>}
            </motion.div>
          )}
        </AnimatePresence>
      </section>
    </div>
  );
}
