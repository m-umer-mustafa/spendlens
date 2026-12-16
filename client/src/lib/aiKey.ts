import { useState, useSyncExternalStore } from "react";

// "Bring your own key": anyone can turn on the Claude features with their own
// Anthropic API key. The key is kept in this browser (localStorage) and sent
// only to this app's own /api routes in a header. The server uses it for that
// request and never stores or logs it.
export const AI_KEY_HEADER = "x-anthropic-key";
const STORAGE = "anthropic-api-key";
const listeners = new Set<() => void>();

export function getAiKey(): string {
  try {
    return localStorage.getItem(STORAGE) ?? "";
  } catch {
    return "";
  }
}

export function setAiKey(key: string) {
  if (key) localStorage.setItem(STORAGE, key);
  else localStorage.removeItem(STORAGE);
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => e.key === STORAGE && listener();
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** The saved key, kept in sync across components and tabs. */
export const useAiKey = () => useSyncExternalStore(subscribe, getAiKey, () => "");

export const maskKey = (key: string) => (key.length > 16 ? `${key.slice(0, 10)}...${key.slice(-4)}` : "saved");

/**
 * Adds the key header to every same-origin /api request, so each API helper
 * does not have to. Requests to any other origin are left untouched.
 */
export function installAiKeyFetch() {
  const original = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const key = getAiKey();
    if (!key) return original(input, init);
    const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(raw, window.location.href);
    if (url.origin !== window.location.origin || !url.pathname.startsWith("/api/")) return original(input, init);
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    if (!headers.has(AI_KEY_HEADER)) headers.set(AI_KEY_HEADER, key);
    return original(input, { ...init, headers });
  };
}

async function checkKey(key: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const r = await fetch("/api/ai-key/check", { method: "POST", headers: { [AI_KEY_HEADER]: key } });
    return await r.json();
  } catch {
    return { ok: false, error: "Could not reach the server. Try again." };
  }
}

/** State for a key form: type a key, check it with Anthropic, then save or remove it. */
export function useAiKeyForm() {
  const saved = useAiKey();
  const [draft, setDraft] = useState("");
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    const key = draft.trim();
    if (!key) return;
    setChecking(true);
    setError(null);
    const result = await checkKey(key);
    setChecking(false);
    if (!result.ok) return setError(result.error ?? "That key did not work.");
    setAiKey(key);
    setDraft("");
  };

  const remove = () => {
    setAiKey("");
    setError(null);
  };

  return { saved, draft, setDraft: (v: string) => (setDraft(v), setError(null)), checking, error, save, remove };
}

export const KEYS_URL = "https://console.anthropic.com/settings/keys";
