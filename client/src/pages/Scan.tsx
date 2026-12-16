import { useRef, useState, type DragEvent } from "react";
import { useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "motion/react";
import { api, rs, type ScanResult, type StatementResult, type StatementRow } from "../lib/api";
import { useApp } from "../lib/store";
import { toast } from "../components/ui";

const SAMPLES = [
  ["imtiaz.png", "Supermarket"],
  ["gloria-jeans.png", "Coffee shop"],
  ["dwatson.png", "Pharmacy"],
  ["bank-transfer.png", "Bank transfer"],
  ["bank-statement.png", "Bank statement"],
];

type Row = StatementRow & { pick: boolean; original: string };

export default function Scan() {
  const { categories, colorOf } = useApp();
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<{ url: string; pdf: boolean; name: string } | null>(null);
  const [scanning, setScanning] = useState(false);
  const [result, setResult] = useState<ScanResult | null>(null);
  const [draft, setDraft] = useState<ScanResult["draft"] | null>(null);
  const [statement, setStatement] = useState<StatementResult | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [saving, setSaving] = useState(false);
  const [showText, setShowText] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  async function scan(file: Blob, name = (file as File).name ?? "upload") {
    setError(null);
    setResult(null);
    setDraft(null);
    setStatement(null);
    setRows([]);
    setShowText(false);
    setPreview({ url: URL.createObjectURL(file), pdf: file.type === "application/pdf", name });
    setScanning(true);
    try {
      const r = await api.scan(file);
      if (r.kind === "statement") {
        setStatement(r);
        setRows(r.transactions.map((t) => ({ ...t, pick: !t.duplicate, original: t.category })));
      } else {
        setResult(r);
        setDraft(r.draft);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setScanning(false);
    }
  }
  const loadSample = async (f: string) => scan(await fetch(`/samples/${f}`).then((r) => r.blob()), f);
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

  const picked = rows.filter((r) => r.pick && r.payee.trim() && r.amount > 0);
  async function saveStatement() {
    if (!picked.length) return;
    setSaving(true);
    try {
      const { added } = await api.addExpenses(
        picked.map((r) => ({
          merchant: r.payee.trim().slice(0, 80),
          amount: Number(r.amount),
          date: r.date,
          category: r.category,
          note: r.description.slice(0, 200),
          source: "statement",
          categorizedBy: r.category !== r.original ? "you" : r.method === "claude" ? "claude" : "statement",
        })),
      );
      toast(`Added ${added} payment${added === 1 ? "" : "s"} from the statement, ${rs(picked.reduce((s, r) => s + r.amount, 0))} in all.`);
      navigate("/expenses");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  const setRow = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, k) => (k === i ? { ...r, ...patch } : r)));

  const ocr = result?.ocr ?? statement?.ocr;

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <section className="min-w-0 space-y-4">
        <h1 className="font-display text-3xl">Scan a receipt or statement</h1>
        <p className="max-w-md">
          Drop a photo of a receipt, a bank transfer, or a bank statement (image or PDF). Spendlens reads it, keeps only the money you spent, works out who it went to, and suggests a category.
        </p>
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          onClick={() => input.current?.click()}
          className={`brut relative grid min-h-[22rem] cursor-pointer place-items-center overflow-hidden transition-colors sm:min-h-[26rem] ${dragging ? "bg-lemon" : "bg-white"}`}
        >
          <input
            ref={input}
            type="file"
            accept="image/*,application/pdf"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) scan(f);
              e.target.value = "";
            }}
          />
          {preview ? (
            <div className="relative max-h-[30rem] max-w-full p-4">
              {preview.pdf ? (
                <div className="grid h-72 w-56 max-w-full place-items-center rounded border-2 border-ink bg-cream p-4 text-center font-mono text-xs">
                  <div>
                    <div className="mx-auto mb-3 grid h-16 w-12 place-items-center rounded-sm border-2 border-ink bg-white font-bold">PDF</div>
                    <p className="break-all">{preview.name}</p>
                  </div>
                </div>
              ) : (
                <img src={preview.url} alt="Uploaded receipt or statement" className="max-h-[28rem] max-w-full rounded border-2 border-ink" />
              )}
              {scanning && (
                <>
                  <motion.div className="absolute inset-x-4 h-1.5 bg-tangerine shadow-[0_0_24px_6px_rgba(255,159,67,0.7)]" initial={{ top: "6%" }} animate={{ top: ["6%", "92%", "6%"] }} transition={{ duration: 2.2, repeat: Infinity, ease: "easeInOut" }} />
                  <div className="absolute inset-4 bg-tangerine/10" />
                </>
              )}
            </div>
          ) : (
            <div className="px-4 text-center">
              <motion.div animate={{ y: [0, -8, 0] }} transition={{ duration: 2.4, repeat: Infinity }} className="mx-auto mb-4 grid h-20 w-16 place-items-center rounded-md border-[2.5px] border-ink bg-cream font-mono text-xs">
                Rs
              </motion.div>
              <p className="font-bold">Drop a receipt or statement here, or click to choose</p>
              <p className="text-sm">PNG, JPG, WebP or PDF up to 8 MB</p>
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-bold">Nothing handy? Try one:</span>
          {SAMPLES.map(([f, label]) => (
            <button key={f} onClick={() => loadSample(f)} className="btn bg-white px-3 py-1 text-xs" disabled={scanning}>
              {label}
            </button>
          ))}
        </div>
      </section>

      <section className="min-w-0 pt-2 lg:pt-14">
        <AnimatePresence mode="wait">
          {scanning && (
            <motion.div key="reading" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="brut bg-lemon p-6 font-mono">
              Reading {preview?.pdf ? "statement" : "image"}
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
              <div className="receipt relative mx-auto max-w-md px-5 pb-8 pt-6 text-sm sm:px-6">
                <p className="text-center text-xs">
                  SPENDLENS · {result.kind === "transfer" ? "BANK TRANSFER" : "RECEIPT"} · READ IN {(result.ocr.ms / 1000).toFixed(1)}s · OCR {result.ocr.confidence}%
                </p>
                <div className="my-3 border-t-2 border-dashed border-ink" />
                <label className="block">
                  <span className="text-[11px] uppercase">{result.kind === "transfer" ? "Sent to" : "Merchant"}</span>
                  <input className="w-full border-b-2 border-ink bg-transparent text-lg font-bold outline-none" value={draft.merchant} onChange={(e) => setDraft({ ...draft, merchant: e.target.value })} />
                </label>
                <div className="mt-3 grid grid-cols-2 gap-4">
                  <label className="min-w-0">
                    <span className="text-[11px] uppercase">Date</span>
                    <input type="date" className="w-full border-b-2 border-ink bg-transparent outline-none" value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} />
                  </label>
                  <label className="min-w-0">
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
                {draft.items.length > 0 && (
                  <>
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
                  </>
                )}
                <div className="my-3 border-t-2 border-dashed border-ink" />
                <label className="flex items-center justify-between gap-3 text-lg font-bold">
                  <span>{result.kind === "transfer" ? "SENT Rs" : "TOTAL Rs"}</span>
                  <input type="number" className="w-36 min-w-0 border-b-2 border-ink bg-transparent text-right outline-none" value={draft.amount} onChange={(e) => setDraft({ ...draft, amount: Number(e.target.value) })} />
                </label>
                <p className="mt-2 text-[11px]">Fields parsed by {result.parsedBy === "claude" ? "Claude" : "rules"}. Edit anything that looks wrong.</p>
              </div>
              <div className="mx-auto mt-8 flex max-w-md gap-3">
                <button onClick={save} className="btn flex-1 bg-mint py-3" disabled={!draft.merchant.trim() || !(draft.amount > 0)}>
                  Save expense
                </button>
                <button onClick={() => setShowText((s) => !s)} className="btn bg-white px-4 text-sm">
                  {showText ? "Hide" : "Show"} text
                </button>
              </div>
            </motion.div>
          )}
          {statement && (
            <motion.div key="statement" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }} className="space-y-4">
              <div className="brut bg-white p-4 sm:p-5">
                <p className="font-mono text-xs">
                  SPENDLENS · BANK STATEMENT · READ IN {(statement.ocr.ms / 1000).toFixed(1)}s{statement.ocr.pdf ? " · PDF TEXT" : ` · OCR ${statement.ocr.confidence}%`}
                </p>
                <h2 className="mt-2 font-display text-2xl">
                  {rows.length} payment{rows.length === 1 ? "" : "s"} out
                </h2>
                <p className="mt-1 text-sm">
                  {statement.received.count > 0
                    ? `Left out ${statement.received.count} incoming payment${statement.received.count === 1 ? "" : "s"} (${rs(statement.received.total)}): money you received is not spending.`
                    : "Only money that left your account is listed."}{" "}
                  Untick anything you do not want to add.
                </p>
              </div>

              {rows.length === 0 ? (
                <p className="brut bg-lemon p-4 font-semibold">No payments going out were found. If the statement has them, try a sharper screenshot or the PDF from your bank.</p>
              ) : (
                <ul className="brut divide-y-2 divide-ink/10 bg-white">
                  {rows.map((r, i) => (
                    <motion.li
                      key={i}
                      initial={{ opacity: 0, x: -8 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ delay: Math.min(i, 12) * 0.04 }}
                      className={`grid grid-cols-[1.5rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 px-3 py-3 sm:px-4 ${r.pick ? "" : "opacity-50"}`}
                    >
                      <input type="checkbox" aria-label={`Add payment to ${r.payee}`} className="h-5 w-5 accent-ink" checked={r.pick} onChange={(e) => setRow(i, { pick: e.target.checked })} />
                      <input aria-label="Paid to" className="min-w-0 truncate border-b-2 border-transparent bg-transparent font-bold outline-none focus:border-ink" value={r.payee} onChange={(e) => setRow(i, { payee: e.target.value })} />
                      <label className="flex items-center justify-end gap-1 font-mono text-sm font-bold">
                        Rs
                        <input type="number" aria-label="Amount" className="w-24 min-w-0 border-b-2 border-transparent bg-transparent text-right outline-none focus:border-ink" value={r.amount} onChange={(e) => setRow(i, { amount: Number(e.target.value) })} />
                      </label>
                      <span />
                      <p className="col-span-2 min-w-0 truncate text-xs text-ink/70" title={r.description}>
                        {r.duplicate && <span className="mr-1 rounded bg-lemon px-1 font-bold text-ink">added before?</span>}
                        {r.date} · {r.description}
                      </p>
                      <span />
                      <select
                        aria-label="Category"
                        className="col-span-2 w-full max-w-64 justify-self-start rounded border-2 border-ink px-1 text-sm font-bold"
                        style={{ background: colorOf(r.category) }}
                        value={r.category}
                        onChange={(e) => setRow(i, { category: e.target.value })}
                      >
                        {categories.map((c) => (
                          <option key={c.name}>{c.name}</option>
                        ))}
                      </select>
                    </motion.li>
                  ))}
                </ul>
              )}

              <div className="flex flex-wrap gap-3">
                <button onClick={saveStatement} className="btn min-w-0 flex-1 bg-mint py-3" disabled={!picked.length || saving}>
                  {saving ? "Adding..." : `Add ${picked.length} payment${picked.length === 1 ? "" : "s"} · ${rs(picked.reduce((s, r) => s + r.amount, 0))}`}
                </button>
                <button onClick={() => setShowText((s) => !s)} className="btn bg-white px-4 text-sm">
                  {showText ? "Hide" : "Show"} text
                </button>
              </div>
              <p className="text-[11px]">Read by {statement.parsedBy === "claude" ? "Claude" : "rules"}. Money sent to a person goes under Online Transactions; money sent to a shop or restaurant gets that shop's category.</p>
            </motion.div>
          )}
        </AnimatePresence>
        {showText && ocr && <pre className="brut mx-auto mt-4 max-h-64 max-w-md overflow-auto whitespace-pre-wrap break-words p-4 font-mono text-xs">{ocr.text}</pre>}
      </section>
    </div>
  );
}
