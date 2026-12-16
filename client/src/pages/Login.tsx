import { useState, type FormEvent } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "motion/react";
import { api } from "../lib/api";
import { useApp } from "../lib/store";
import { Logo } from "../components/ui";

const STICKERS = [
  { text: "Foodpanda  Rs 1,840", tag: "Food & Dining", color: "#ff9f43", x: 0, y: 30, r: -7 },
  { text: "Careem  Rs 620", tag: "Transport", color: "#7cc4ff", x: 230, y: 120, r: 5 },
  { text: "Netflix  Rs 1,100", tag: "Subscriptions", color: "#b197fc", x: 440, y: 10, r: -3 },
];

export default function Login() {
  const { user, setUser } = useApp();
  const navigate = useNavigate();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (user) return <Navigate to="/" replace />;

  async function run(fn: () => Promise<Awaited<ReturnType<typeof api.me>>>) {
    setBusy(true);
    setError(null);
    try {
      setUser(await fn());
      navigate("/");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const submit = (e: FormEvent) => {
    e.preventDefault();
    run(() => (mode === "signin" ? api.login(email, password) : api.register(name, email, password)));
  };
  const demo = () => run(async () => {
    const d = await api.demo();
    return api.login(d.email, d.password);
  });

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.15fr_1fr]">
      <section className="relative hidden overflow-hidden border-r-[2.5px] border-ink bg-lemon p-12 lg:block">
        <Logo size={34} />
        <motion.h1 initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="mt-16 max-w-xl font-display text-6xl leading-[1.02]">
          Know where every rupee went.
        </motion.h1>
        <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.2 }} className="mt-6 max-w-md text-lg font-medium">
          Snap a receipt. Spendlens reads it, files it under the right category and answers questions like "how much did I spend on food last month?"
        </motion.p>
        <div className="relative mt-14 h-64">
          {STICKERS.map((s, i) => (
            <motion.div
              key={s.text}
              initial={{ opacity: 0, y: 40, rotate: 0 }}
              animate={{ opacity: 1, y: [0, -8, 0], rotate: s.r }}
              transition={{ opacity: { delay: 0.3 + i * 0.15 }, rotate: { delay: 0.3 + i * 0.15, type: "spring" }, y: { delay: 0.3 + i * 0.4, duration: 4, repeat: Infinity, ease: "easeInOut" } }}
              className="receipt absolute w-56 px-4 pb-4 pt-3"
              style={{ left: s.x, top: s.y }}
            >
              <p className="text-sm font-bold">{s.text}</p>
              <span className="mt-2 inline-block rounded border-2 border-ink px-1.5 text-[11px] font-bold" style={{ background: s.color }}>
                {s.tag}
              </span>
            </motion.div>
          ))}
        </div>
      </section>

      <section className="grid place-items-center p-6">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <Logo />
          </div>
          <div className="mb-6 flex rounded-xl border-[2.5px] border-ink bg-white p-1">
            {(["signin", "signup"] as const).map((m) => (
              <button key={m} onClick={() => setMode(m)} className="relative flex-1 rounded-lg py-2 text-sm font-bold">
                {mode === m && <motion.span layoutId="auth-tab" className="absolute inset-0 rounded-lg bg-ink" />}
                <span className={`relative ${mode === m ? "text-white" : ""}`}>{m === "signin" ? "Sign in" : "Create account"}</span>
              </button>
            ))}
          </div>
          <form onSubmit={submit} className="brut space-y-4 p-6">
            <AnimatePresence initial={false}>
              {mode === "signup" && (
                <motion.label initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="block overflow-hidden">
                  <span className="mb-1 block text-sm font-bold">Name</span>
                  <input className="field" value={name} onChange={(e) => setName(e.target.value)} required={mode === "signup"} autoComplete="name" />
                </motion.label>
              )}
            </AnimatePresence>
            <label className="block">
              <span className="mb-1 block text-sm font-bold">Email</span>
              <input className="field" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm font-bold">Password</span>
              <input className="field" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={mode === "signup" ? 8 : 1} autoComplete={mode === "signin" ? "current-password" : "new-password"} />
            </label>
            {error && (
              <motion.p initial={{ x: -6 }} animate={{ x: [6, -4, 2, 0] }} className="rounded-lg border-2 border-ink bg-red/20 px-3 py-2 text-sm font-semibold">
                {error}
              </motion.p>
            )}
            <button disabled={busy} className="btn w-full bg-ink py-3 text-white">
              {mode === "signin" ? "Sign in" : "Create account"}
            </button>
          </form>
          <div className="my-5 flex items-center gap-3 font-mono text-xs">
            <span className="h-0.5 flex-1 bg-ink" /> or <span className="h-0.5 flex-1 bg-ink" />
          </div>
          <button onClick={demo} disabled={busy} className="btn w-full bg-mint py-3">
            Explore the demo account
          </button>
          <p className="mt-3 text-center text-xs">Four months of sample spending, ready to explore.</p>
        </div>
      </section>
    </div>
  );
}
