export type User = { id: string; name: string; email: string; budgets: Record<string, number> };
export type Category = { name: string; color: string };
export type Item = { name: string; amount: number; qty: number };
export type Expense = { _id: string; merchant: string; amount: number; date: string; category: string; items?: Item[]; source: string; categorizedBy?: string };
export type Summary = {
  month: string;
  total: number;
  count: number;
  previousTotal: number;
  byCategory: { category: string; total: number; count: number }[];
  daily: { day: number; total: number }[];
  budgets: { category: string; limit: number; spent: number; projected: number; status: "ok" | "at-risk" | "over" }[];
  anomalies: (Expense & { typical: number; times: number })[];
  recurring: { merchant: string; category: string; amount: number; occurrences: number; nextDate: string; dueInDays: number }[];
};
type Ocr = { text: string; confidence: number; ms: number; pdf?: boolean };
export type ScanResult = {
  kind: "receipt" | "transfer";
  draft: { merchant: string; amount: number; date: string; items: Item[]; category: string };
  category: { category: string; confidence: number; method: string };
  ocr: Ocr;
  parsedBy: string;
};
export type StatementRow = { date: string; description: string; payee: string; amount: number; kind: string; category: string; method: string; duplicate: boolean };
export type StatementResult = {
  kind: "statement";
  transactions: StatementRow[];
  received: { count: number; total: number };
  skipped: number;
  ocr: Ocr;
  parsedBy: string;
};
export type AskResult = {
  question: string;
  answer: string;
  spec: { metric: string; groupBy: string; category: string | null; merchant: string | null; from: string | null; to: string | null; periodLabel: string | null };
  pipeline: unknown[];
  rows: ({ _id?: string | null; value?: number; count?: number } & Partial<Expense>)[];
  parsedBy: string;
};

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { credentials: "include", ...init });
  if (r.status === 204) return undefined as T;
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(body.error ?? `Request failed (${r.status})`), { status: r.status });
  return body as T;
}
const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export const api = {
  me: () => req<User>("/api/auth/me"),
  login: (email: string, password: string) => req<User>("/api/auth/login", json("POST", { email, password })),
  register: (name: string, email: string, password: string) => req<User>("/api/auth/register", json("POST", { name, email, password })),
  logout: () => req<void>("/api/auth/logout", { method: "POST" }),
  demo: () => req<{ email: string; password: string }>("/api/demo"),
  meta: () => req<{ categories: Category[]; claude: boolean; serverKey: boolean }>("/api/meta"),
  summary: (month: string) => req<Summary>(`/api/summary?month=${month}`),
  expenses: (month?: string, category?: string) => req<Expense[]>(`/api/expenses?${new URLSearchParams({ ...(month && { month }), ...(category && { category }) })}`),
  addExpense: (e: object) => req<Expense>("/api/expenses", json("POST", e)),
  updateExpense: (id: string, e: object) => req<{ expense: Expense; relabelled: number }>(`/api/expenses/${id}`, json("PATCH", e)),
  deleteExpense: (id: string) => req<void>(`/api/expenses/${id}`, { method: "DELETE" }),
  scan: (file: Blob) => {
    const fd = new FormData();
    fd.append("receipt", file, file.type === "application/pdf" ? "statement.pdf" : "receipt.png");
    return req<ScanResult | StatementResult>("/api/receipts/scan", { method: "POST", body: fd });
  },
  addExpenses: (expenses: object[]) => req<{ added: number }>("/api/expenses/bulk", json("POST", { expenses })),
  ask: (question: string) => req<AskResult>("/api/ask", json("POST", { question })),
};

export const rs = (n: number) => `Rs ${Math.round(n).toLocaleString("en-US")}`;
export const monthKey = (d = new Date()) => d.toISOString().slice(0, 7);
export const shiftMonth = (key: string, by: number) => {
  const [y, m] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
};
export const monthLabel = (key: string) =>
  new Date(`${key}-01T00:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
