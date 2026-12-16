import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AnimatePresence, motion } from "motion/react";
import { api, monthKey, monthLabel, rs, shiftMonth, type Summary } from "../lib/api";
import { useApp } from "../lib/store";
import { CategoryChip, CountUp, Donut } from "../components/ui";

const STATUS = { ok: "#7ee0b5", "at-risk": "#ffe066", over: "#ff5d5d" };

function DailyBars({ data, month }: { data: Summary["daily"]; month: string }) {
  const [y, m] = month.split("-").map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const byDay = new Map(data.map((d) => [d.day, d.total]));
  const max = Math.max(1, ...data.map((d) => d.total));
  const today = monthKey() === month ? new Date().getUTCDate() : -1;
  return (
    <div className="flex h-40 items-end gap-[3px]">
      {Array.from({ length: days }, (_, i) => {
        const v = byDay.get(i + 1) ?? 0;
        return (
          <div key={i} className="group relative flex h-full flex-1 items-end">
            <motion.div
              initial={{ height: 0 }}
              animate={{ height: `${Math.max(v ? 4 : 1, (v / max) * 100)}%` }}
              transition={{ delay: i * 0.012, type: "spring", stiffness: 200, damping: 22 }}
              className={`w-full rounded-t-[3px] border-2 border-ink ${i + 1 === today ? "bg-tangerine" : v ? "bg-sky" : "bg-ink/10"}`}
            />
            {v > 0 && (
              <span className="pointer-events-none absolute -top-7 left-1/2 z-10 hidden -translate-x-1/2 whitespace-nowrap rounded border-2 border-ink bg-white px-1.5 font-mono text-[10px] group-hover:block">
                {i + 1}: {rs(v)}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

export default function Dashboard() {
  const { colorOf } = useApp();
  const [month, setMonth] = useState(monthKey());
  const [s, setS] = useState<Summary | null>(null);

  useEffect(() => {
    api.summary(month).then(setS);
  }, [month]);

  const change = s && s.previousTotal ? Math.round(((s.total - s.previousTotal) / s.previousTotal) * 100) : null;
  const [y, m] = month.split("-").map(Number);
  const elapsed = monthKey() === month ? new Date().getUTCDate() : new Date(Date.UTC(y, m, 0)).getUTCDate();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button className="btn bg-white px-3 py-1.5" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Previous month">
            ←
          </button>
          <AnimatePresence mode="wait">
            <motion.h1 key={month} initial={{ y: 10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -10, opacity: 0 }} className="min-w-0 text-center font-display text-2xl sm:min-w-64 sm:text-3xl">
              {monthLabel(month)}
            </motion.h1>
          </AnimatePresence>
          <button className="btn bg-white px-3 py-1.5" onClick={() => setMonth(shiftMonth(month, 1))} disabled={month >= monthKey()} aria-label="Next month">
            →
          </button>
        </div>
        <div className="flex gap-3">
          <Link to="/scan" className="btn bg-tangerine px-4 py-2 text-sm">
            Scan a receipt
          </Link>
          <Link to="/ask" className="btn bg-lilac px-4 py-2 text-sm">
            Ask a question
          </Link>
        </div>
      </div>

      {s && (
        <>
          <div className="grid gap-4 md:grid-cols-4">
            {[
              ["Spent", <CountUp key="t" value={s.total} />, "bg-lemon"],
              [
                "vs last month",
                change == null ? "—" : <span key="c">{change > 0 ? "▲" : "▼"} {Math.abs(change)}%</span>,
                change != null && change > 0 ? "bg-pink" : "bg-mint",
              ],
              ["Purchases", <CountUp key="n" value={s.count} format={(n) => String(Math.round(n))} />, "bg-white"],
              ["Daily average", <CountUp key="d" value={s.total / elapsed} />, "bg-sky"],
            ].map(([label, value, bg], i) => (
              <motion.div key={label as string} initial={{ y: 16, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: i * 0.06 }} className={`brut p-5 ${bg}`}>
                <p className="font-mono text-xs uppercase">{label}</p>
                <p className="mt-1 font-display text-3xl">{value}</p>
              </motion.div>
            ))}
          </div>

          <div className="grid gap-6 lg:grid-cols-[1fr_1.4fr]">
            <section className="brut p-6">
              <h2 className="mb-4 font-display text-lg">Where it went</h2>
              <div className="flex flex-wrap items-center gap-6">
                <Donut data={s.byCategory.map((c) => ({ label: c.category, value: c.total, color: colorOf(c.category) }))} />
                <ul className="min-w-40 flex-1 space-y-1.5 text-sm">
                  {s.byCategory.map((c) => (
                    <li key={c.category} className="flex items-center gap-2">
                      <span className="h-3 w-3 rounded-sm border-2 border-ink" style={{ background: colorOf(c.category) }} />
                      <span className="flex-1 font-medium">{c.category}</span>
                      <span className="font-mono text-xs">{rs(c.total)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </section>
            <section className="brut p-6">
              <div className="mb-4 flex items-baseline justify-between">
                <h2 className="font-display text-lg">Day by day</h2>
                <span className="font-mono text-xs">orange = today</span>
              </div>
              <DailyBars data={s.daily} month={month} />
            </section>
          </div>

          <div className="grid gap-6 lg:grid-cols-3">
            <section className="brut p-6">
              <h2 className="mb-4 font-display text-lg">Budgets</h2>
              <div className="space-y-4">
                {s.budgets.map((b, i) => (
                  <div key={b.category}>
                    <div className="mb-1 flex items-center justify-between text-sm">
                      <span className="font-bold">{b.category}</span>
                      <span className="font-mono text-xs">
                        {rs(b.spent)} / {rs(b.limit)}
                      </span>
                    </div>
                    <div className="relative h-5 overflow-hidden rounded-md border-2 border-ink bg-white">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${Math.min(100, (b.spent / b.limit) * 100)}%` }}
                        transition={{ delay: 0.1 + i * 0.08, duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
                        className="h-full border-r-2 border-ink"
                        style={{ background: STATUS[b.status] }}
                      />
                      {b.status !== "over" && b.projected > b.spent && (
                        <span className="absolute top-0 h-full w-0.5 bg-ink" style={{ left: `${Math.min(99, (b.projected / b.limit) * 100)}%` }} title="Projected by month end" />
                      )}
                    </div>
                    <p className="mt-1 text-xs">
                      {b.status === "over" ? `Over by ${rs(b.spent - b.limit)}` : b.status === "at-risk" ? `On track for ${rs(b.projected)}, over budget` : `On track for ${rs(b.projected)}`}
                    </p>
                  </div>
                ))}
              </div>
            </section>

            <section className="brut p-6">
              <h2 className="mb-4 font-display text-lg">Unusual spending</h2>
              {s.anomalies.length ? (
                <ul className="space-y-3">
                  {s.anomalies.map((a, i) => (
                    <motion.li key={a._id} initial={{ x: -12, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ delay: 0.2 + i * 0.1 }} className="brut-sm bg-pink/40 p-3">
                      <div className="flex items-center justify-between">
                        <span className="font-bold">{a.merchant}</span>
                        <span className="font-display">{rs(a.amount)}</span>
                      </div>
                      <p className="mt-1 text-xs">
                        <b>{a.times}x</b> your usual {rs(a.typical)} · {new Date(a.date).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}
                      </p>
                    </motion.li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm">Nothing out of the ordinary this month.</p>
              )}
            </section>

            <section className="brut p-6">
              <h2 className="mb-4 font-display text-lg">Coming up</h2>
              <ul className="space-y-2">
                {[...s.recurring].sort((a, b) => a.dueInDays - b.dueInDays).map((r) => (
                  <li key={r.merchant} className="flex items-center gap-3">
                    <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-lg border-2 border-ink text-center font-mono text-[10px] leading-tight ${r.dueInDays <= 5 ? "bg-tangerine" : "bg-white"}`}>
                      <span>
                        <b className="block text-sm">{Math.max(0, r.dueInDays)}</b>days
                      </span>
                    </span>
                    <span className="flex-1">
                      <span className="block font-bold">{r.merchant}</span>
                      <CategoryChip name={r.category} small />
                    </span>
                    <span className="font-mono text-sm">{rs(r.amount)}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-4 text-xs">Detected from repeating monthly payments.</p>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
