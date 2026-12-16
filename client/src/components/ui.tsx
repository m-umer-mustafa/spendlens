import { useEffect, useState, type ReactNode } from "react";
import { animate, AnimatePresence, motion, useMotionValue, useTransform } from "motion/react";
import { NavLink, useNavigate } from "react-router-dom";
import { api, rs } from "../lib/api";
import { useApp } from "../lib/store";
import AiKeyMenu from "./AiKeyMenu";

export function Logo({ size = 28 }: { size?: number }) {
  return (
    <span className="flex items-center gap-2">
      <svg width={size} height={size} viewBox="0 0 64 64">
        <rect x="4" y="4" width="56" height="56" rx="12" fill="#ffe066" stroke="#111" strokeWidth="5" />
        <circle cx="28" cy="28" r="12" fill="#fff" stroke="#111" strokeWidth="5" />
        <path d="M37 37l11 11" stroke="#111" strokeWidth="7" strokeLinecap="round" />
      </svg>
      <span className="font-display text-xl tracking-tight">spendlens</span>
    </span>
  );
}

const TABS = [
  ["/", "Dashboard"],
  ["/expenses", "Expenses"],
  ["/scan", "Scan receipt"],
  ["/ask", "Ask"],
] as const;

export function Shell({ children }: { children: ReactNode }) {
  const { user, setUser, serverKey } = useApp();
  const navigate = useNavigate();
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 border-b-[2.5px] border-ink bg-cream/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 sm:px-6">
          <Logo />
          {/* On phones the tabs take a full row of their own under the logo. */}
          <nav className="order-last grid w-full grid-cols-4 gap-1 md:order-none md:flex md:w-auto">
            {TABS.map(([to, label]) => (
              <NavLink key={to} to={to} end={to === "/"} className="relative min-w-0 rounded-lg px-0.5 py-2 text-center text-[13px] font-bold md:px-3.5 md:text-sm">
                {({ isActive }) => (
                  <>
                    {isActive && <motion.span layoutId="tab" className="absolute inset-0 rounded-lg border-2 border-ink bg-lemon" transition={{ type: "spring", stiffness: 500, damping: 35 }} />}
                    <span className="relative block truncate">
                      {label === "Scan receipt" ? (
                        <>
                          Scan<span className="hidden md:inline"> receipt</span>
                        </>
                      ) : label === "Dashboard" ? (
                        <>
                          <span className="md:hidden">Home</span>
                          <span className="hidden md:inline">Dashboard</span>
                        </>
                      ) : (
                        label
                      )}
                    </span>
                  </>
                )}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2 text-sm sm:gap-3">
            <AiKeyMenu serverKey={serverKey} />
            <span className="hidden font-semibold sm:inline">{user?.name}</span>
            <button
              className="btn bg-white px-3 py-1.5 text-xs"
              onClick={async () => {
                await api.logout();
                setUser(null);
                navigate("/login");
              }}
            >
              Sign out
            </button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8">{children}</main>
    </div>
  );
}

/** Animates a number from its previous value to the new one. */
export function CountUp({ value, format = rs }: { value: number; format?: (n: number) => string }) {
  const mv = useMotionValue(0);
  const text = useTransform(mv, (v) => format(v));
  useEffect(() => {
    const c = animate(mv, value, { duration: 0.9, ease: [0.22, 1, 0.36, 1] });
    return () => c.stop();
  }, [value, mv]);
  return <motion.span>{text}</motion.span>;
}

export function CategoryChip({ name, small }: { name: string; small?: boolean }) {
  const { colorOf } = useApp();
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-md border-2 border-ink font-bold ${small ? "px-1.5 py-0 text-[11px]" : "px-2 py-0.5 text-xs"}`} style={{ background: colorOf(name) }}>
      {name}
    </span>
  );
}

/** Donut chart drawn with SVG arcs; segments sweep in one after another. */
export function Donut({ data, size = 220 }: { data: { label: string; value: number; color: string }[]; size?: number }) {
  const total = data.reduce((s, d) => s + d.value, 0) || 1;
  const r = size / 2 - 22;
  const c = 2 * Math.PI * r;
  let offset = 0;
  const [hover, setHover] = useState<number | null>(null);
  const focus = hover != null ? data[hover] : null;
  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#111" strokeWidth={34} />
        {data.map((d, i) => {
          const len = (d.value / total) * c;
          const seg = (
            <motion.circle
              key={d.label}
              cx={size / 2}
              cy={size / 2}
              r={r}
              fill="none"
              stroke={d.color}
              strokeWidth={hover === i ? 30 : 27}
              strokeDasharray={`${Math.max(0, len - 3)} ${c}`}
              initial={{ strokeDashoffset: -offset + len }}
              animate={{ strokeDashoffset: -offset }}
              transition={{ delay: 0.1 + i * 0.07, duration: 0.5, ease: "easeOut" }}
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              className="cursor-pointer"
            />
          );
          offset += len;
          return seg;
        })}
      </svg>
      <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
        <div>
          <p className="font-mono text-[11px] uppercase">{focus ? focus.label : "Total"}</p>
          <p className="font-display text-xl">{rs(focus ? focus.value : total)}</p>
          {focus && <p className="font-mono text-xs">{Math.round((focus.value / total) * 100)}%</p>}
        </div>
      </div>
    </div>
  );
}

type ToastMsg = { id: number; text: string };
let pushToast: (t: string) => void = () => {};
export const toast = (t: string) => pushToast(t);

export function Toaster() {
  const [items, setItems] = useState<ToastMsg[]>([]);
  useEffect(() => {
    pushToast = (text) => {
      const id = Date.now() + Math.random();
      setItems((x) => [...x, { id, text }]);
      setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), 4200);
    };
  }, []);
  return (
    <div className="fixed bottom-5 right-5 z-50 flex flex-col items-end gap-2">
      <AnimatePresence>
        {items.map((t) => (
          <motion.div key={t.id} initial={{ opacity: 0, y: 20, rotate: -2 }} animate={{ opacity: 1, y: 0, rotate: 0 }} exit={{ opacity: 0, x: 40 }} className="brut max-w-sm bg-lemon px-4 py-3 text-sm font-semibold">
            {t.text}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
