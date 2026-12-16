import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { KEYS_URL, maskKey, useAiKeyForm } from "../lib/aiKey";

/** Sticker-style header control for turning on Claude with your own Anthropic API key. */
export default function AiKeyMenu({ serverKey }: { serverKey: boolean }) {
  const [open, setOpen] = useState(false);
  const form = useAiKeyForm();
  const ref = useRef<HTMLDivElement>(null);
  const on = Boolean(form.saved) || serverKey;

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className={`btn px-3 py-1.5 text-xs ${on ? "bg-mint" : "bg-white"}`}>
        {on ? "Claude: on" : "Claude: off"}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -10, rotate: -2, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, rotate: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.96, transition: { duration: 0.12 } }}
            transition={{ type: "spring", stiffness: 520, damping: 28 }}
            style={{ transformOrigin: "top right" }}
            className="brut absolute right-0 top-12 z-50 w-[22rem] p-5"
          >
            <span className="inline-block -rotate-2 rounded-md border-2 border-ink bg-lemon px-2 py-0.5 font-mono text-[11px] font-bold">BRING YOUR OWN KEY</span>
            <h3 className="mt-3 font-display text-lg leading-tight">Let Claude read the messy receipts</h3>
            <p className="mt-1.5 text-sm leading-snug">
              With your Anthropic API key, Claude cleans up blurry receipt scans and answers trickier spending questions. Everything else works without it.
            </p>

            {form.saved ? (
              <div className="brut-sm mt-4 flex items-center justify-between bg-cream px-3 py-2">
                <span className="font-mono text-xs">{maskKey(form.saved)}</span>
                <button onClick={form.remove} className="text-xs font-bold text-red underline-offset-2 hover:underline">
                  Remove key
                </button>
              </div>
            ) : (
              <form
                className="mt-4 space-y-2.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  form.save();
                }}
              >
                <input
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="sk-ant-..."
                  value={form.draft}
                  onChange={(e) => form.setDraft(e.target.value)}
                  className="field font-mono text-sm"
                />
                <AnimatePresence>
                  {form.error && (
                    <motion.p initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: [0, -5, 5, -3, 0] }} exit={{ opacity: 0 }} className="text-xs font-bold text-red">
                      {form.error}
                    </motion.p>
                  )}
                </AnimatePresence>
                <button disabled={!form.draft.trim() || form.checking} className="btn w-full bg-tangerine py-2 text-sm">
                  {form.checking ? "Checking with Anthropic..." : "Check and save"}
                </button>
              </form>
            )}

            <p className="mt-4 border-t-2 border-dashed border-ink/30 pt-3 text-[11px] leading-relaxed">
              Your key stays in this browser and only travels to this app's server with AI requests. It is never saved there, and usage is billed to your
              Anthropic account.{" "}
              <a href={KEYS_URL} target="_blank" rel="noreferrer" className="font-bold underline">
                Get a key
              </a>
            </p>
            {serverKey && !form.saved && <p className="mt-2 text-[11px] font-bold">This server already has a key, so Claude is on for everyone.</p>}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
