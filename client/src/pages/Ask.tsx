import { useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import { api, rs, type AskResult } from "../lib/api";
import { useApp } from "../lib/store";
import { CategoryChip } from "../components/ui";

const SUGGESTIONS = [
  "How much did I spend on eating out last month?",
  "Spending by category since September",
  "How many Careem rides this month?",
  "What were my top 5 purchases over 5k?",
  "Monthly spending at Foodpanda",
  "Average grocery bill in November",
];

function Visual({ r }: { r: AskResult }) {
  const { colorOf } = useApp();
  const { spec, rows } = r;
  if (!rows.length) return null;
  if (spec.metric === "list" || spec.metric === "max") {
    return (
      <ul className="divide-y-2 divide-ink rounded-lg border-2 border-ink bg-white">
        {rows.map((e, i) => (
          <li key={i} className="flex items-center gap-3 px-3 py-2 text-sm">
            <span className="font-mono text-xs">{new Date(e.date!).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</span>
            <span className="flex-1 font-bold">{e.merchant}</span>
            {e.category && <CategoryChip name={e.category} small />}
            <span className="w-24 text-right font-display">{rs(e.amount!)}</span>
          </li>
        ))}
      </ul>
    );
  }
  if (spec.groupBy === "none") return null;
  const max = Math.max(...rows.map((x) => x.value ?? 0));
  const fmt = (v: number) => (spec.metric === "count" ? String(v) : rs(v));
  const label = (id: string) => (spec.groupBy === "month" ? new Date(`${id}-01T00:00:00Z`).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" }) : id);
  return (
    <div className="space-y-2">
      {rows.map((x, i) => (
        <div key={String(x._id)} className="grid grid-cols-[9rem_1fr_6.5rem] items-center gap-3 text-sm">
          <span className="truncate font-bold">{label(String(x._id))}</span>
          <div className="h-6 rounded-md border-2 border-ink bg-white">
            <motion.div
              initial={{ width: 0 }}
              animate={{ width: `${((x.value ?? 0) / max) * 100}%` }}
              transition={{ delay: 0.15 + i * 0.06, duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
              className="h-full rounded-[4px] border-r-2 border-ink"
              style={{ background: spec.groupBy === "category" ? colorOf(String(x._id)) : "#7cc4ff" }}
            />
          </div>
          <span className="text-right font-mono text-xs">{fmt(x.value ?? 0)}</span>
        </div>
      ))}
    </div>
  );
}

function AnswerCard({ r }: { r: AskResult }) {
  const [open, setOpen] = useState(false);
  const scalar = r.spec.groupBy === "none" && !["list", "max"].includes(r.spec.metric) && r.rows[0]?.value != null;
  return (
    <motion.article layout initial={{ opacity: 0, y: 24, rotate: -1 }} animate={{ opacity: 1, y: 0, rotate: 0 }} className="brut space-y-4 p-6">
      <p className="font-mono text-xs uppercase">You asked</p>
      <p className="-mt-2 text-lg font-semibold">"{r.question}"</p>
      {scalar && (
        <p className="font-display text-5xl">
          {r.spec.metric === "count" ? r.rows[0].value : rs(r.rows[0].value!)}
        </p>
      )}
      <p className="rounded-lg border-2 border-ink bg-lemon px-4 py-3 font-semibold">{r.answer}</p>
      <Visual r={r} />
      <button onClick={() => setOpen((o) => !o)} className="font-mono text-xs underline underline-offset-4">
        {open ? "Hide" : "How I worked this out"}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <div className="grid gap-3 md:grid-cols-2">
              <div>
                <p className="mb-1 text-xs font-bold">1. Question parsed by {r.parsedBy} into a query spec</p>
                <pre className="max-h-72 overflow-auto rounded-lg border-2 border-ink bg-ink p-3 font-mono text-[11px] text-mint">{JSON.stringify(r.spec, null, 2)}</pre>
              </div>
              <div>
                <p className="mb-1 text-xs font-bold">2. Spec compiled to a MongoDB aggregation</p>
                <pre className="max-h-72 overflow-auto rounded-lg border-2 border-ink bg-ink p-3 font-mono text-[11px] text-lemon">{JSON.stringify(r.pipeline, null, 2)}</pre>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.article>
  );
}

export default function Ask() {
  const { claude } = useApp();
  const [q, setQ] = useState("");
  const [answers, setAnswers] = useState<AskResult[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function ask(question: string) {
    if (!question.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api.ask(question);
      setAnswers((a) => [r, ...a]);
      setQ("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const submit = (e: FormEvent) => {
    e.preventDefault();
    ask(q);
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="font-display text-3xl">Ask about your spending</h1>
        <p className="mt-1">
          Plain English in, real numbers out. Questions are turned into a validated query, never raw database code{claude ? ", with Claude handling the tricky ones" : ""}.
        </p>
      </div>
      <form onSubmit={submit} className="flex gap-3">
        <input className="field brut-sm flex-1 py-3 text-lg" placeholder="How much did I spend on transport this month?" value={q} onChange={(e) => setQ(e.target.value)} maxLength={300} />
        <button className="btn bg-lilac px-6" disabled={busy}>
          {busy ? "..." : "Ask"}
        </button>
      </form>
      <div className="flex flex-wrap gap-2">
        {SUGGESTIONS.map((s, i) => (
          <motion.button key={s} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }} onClick={() => ask(s)} className="rounded-full border-2 border-ink bg-white px-3 py-1 text-xs font-semibold hover:bg-lemon">
            {s}
          </motion.button>
        ))}
      </div>
      {error && <p className="brut bg-red/30 p-3 font-semibold">{error}</p>}
      <div className="space-y-5">
        <AnimatePresence initial={false}>
          {answers.map((r, i) => (
            <AnswerCard key={answers.length - i} r={r} />
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
}
