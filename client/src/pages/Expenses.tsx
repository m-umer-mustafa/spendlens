import { useEffect, useMemo, useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import { api, monthKey, monthLabel, rs, shiftMonth, type Expense } from "../lib/api";
import { useApp } from "../lib/store";
import { toast } from "../components/ui";

const METHOD_LABEL: Record<string, string> = { "merchant list": "known merchant", embedding: "AI guess", learned: "learned", you: "you", statement: "payee", claude: "Claude" };

export default function Expenses() {
  const { categories, colorOf } = useApp();
  const [month, setMonth] = useState(monthKey());
  const [filter, setFilter] = useState<string>("");
  const [rows, setRows] = useState<Expense[]>([]);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ merchant: "", amount: "", date: new Date().toISOString().slice(0, 10) });

  const load = () => api.expenses(month, filter || undefined).then(setRows);
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month, filter]);

  const groups = useMemo(() => {
    const map = new Map<string, Expense[]>();
    for (const r of rows) {
      const k = r.date.slice(0, 10);
      if (!map.has(k)) map.set(k, []);
      map.get(k)!.push(r);
    }
    return [...map.entries()];
  }, [rows]);

  async function changeCategory(e: Expense, category: string) {
    const { relabelled } = await api.updateExpense(e._id, { category });
    toast(`Got it: ${e.merchant} is ${category} from now on.${relabelled ? ` Updated ${relabelled} other expense${relabelled === 1 ? "" : "s"} too.` : ""}`);
    load();
  }

  async function remove(e: Expense) {
    setRows((r) => r.filter((x) => x._id !== e._id));
    await api.deleteExpense(e._id);
  }

  async function add(ev: FormEvent) {
    ev.preventDefault();
    const created = await api.addExpense({ merchant: form.merchant, amount: Number(form.amount), date: form.date });
    toast(`Added ${created.merchant} under ${created.category}.`);
    setForm({ ...form, merchant: "", amount: "" });
    setAdding(false);
    load();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn bg-white px-3 py-1.5" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Previous month">
          ←
        </button>
        <h1 className="min-w-0 text-center font-display text-2xl sm:min-w-56">{monthLabel(month)}</h1>
        <button className="btn bg-white px-3 py-1.5" disabled={month >= monthKey()} onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Next month">
          →
        </button>
        <button className="btn ml-auto bg-mint px-4 py-2 text-sm" onClick={() => setAdding((a) => !a)}>
          {adding ? "Cancel" : "+ Add expense"}
        </button>
      </div>

      <AnimatePresence>
        {adding && (
          <motion.form onSubmit={add} initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <div className="brut grid gap-3 p-4 md:grid-cols-[2fr_1fr_1fr_auto]">
              <input className="field" placeholder="Merchant, e.g. Savour Foods" value={form.merchant} onChange={(e) => setForm({ ...form, merchant: e.target.value })} required />
              <input className="field" type="number" min="1" placeholder="Amount (Rs)" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} required />
              <input className="field" type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} required />
              <button className="btn bg-ink px-5 text-white">Save</button>
              <p className="text-xs md:col-span-4">Leave the category to Spendlens: it uses your past corrections, a list of known merchants and an embedding model.</p>
            </div>
          </motion.form>
        )}
      </AnimatePresence>

      <div className="flex flex-wrap gap-2">
        {[{ name: "", color: "#fff" }, ...categories].map((c) => (
          <button
            key={c.name || "all"}
            onClick={() => setFilter(c.name)}
            className={`rounded-lg border-2 border-ink px-2.5 py-1 text-xs font-bold transition ${filter === c.name ? "-translate-y-0.5 shadow-[3px_3px_0_#111]" : "opacity-70"}`}
            style={{ background: c.name ? c.color : "#fff" }}
          >
            {c.name || "All"}
          </button>
        ))}
      </div>

      <div className="space-y-5">
        {groups.map(([day, list]) => (
          <section key={day}>
            <h2 className="mb-2 font-mono text-xs uppercase">
              {new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })} · {rs(list.reduce((s, e) => s + e.amount, 0))}
            </h2>
            <div className="brut divide-y-2 divide-ink overflow-hidden">
              <AnimatePresence initial={false}>
                {list.map((e) => (
                  <motion.div key={e._id} layout exit={{ opacity: 0, x: 60, height: 0 }} className="group grid grid-cols-[2.25rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 bg-white px-3 py-3 sm:flex sm:gap-4 sm:px-4">
                    <span className="h-9 w-9 shrink-0 rounded-lg border-2 border-ink" style={{ background: colorOf(e.category) }} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-bold">{e.merchant}</p>
                      <p className="font-mono text-[11px]">
                        {e.source === "receipt" ? "scanned receipt · " : e.source === "statement" ? "bank statement · " : ""}sorted by {METHOD_LABEL[e.categorizedBy ?? ""] ?? e.categorizedBy}
                      </p>
                    </div>
                    <select
                      value={e.category}
                      onChange={(ev) => changeCategory(e, ev.target.value)}
                      className="col-start-2 row-start-2 max-w-full justify-self-start rounded-md border-2 border-ink px-2 py-1 text-xs font-bold"
                      style={{ background: colorOf(e.category) }}
                      aria-label={`Category for ${e.merchant}`}
                    >
                      {categories.map((c) => (
                        <option key={c.name}>{c.name}</option>
                      ))}
                    </select>
                    <span className="col-start-3 row-start-1 whitespace-nowrap text-right font-display sm:w-28">{rs(e.amount)}</span>
                    <button onClick={() => remove(e)} className="col-start-3 row-start-2 justify-self-end px-1 opacity-0 transition focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-60" aria-label={`Delete ${e.merchant}`}>
                      ✕
                    </button>
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
          </section>
        ))}
        {!rows.length && <p className="brut p-6 text-center">No expenses here yet.</p>}
      </div>
    </div>
  );
}
