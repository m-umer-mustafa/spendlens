# Spendlens

**Live demo:** https://spendlens-j4jz.onrender.com (click "Explore the demo account" on the sign-in page). Hosted on Render's free tier, so the first request after a quiet spell can take up to a minute while the server wakes up.

**An AI expense tracker: snap a receipt, it reads and files it, then answer questions about your spending in plain English.**

![Dashboard](docs/screenshots/02-dashboard.png)

Spendlens is a full-stack MERN app with three AI features that each solve a real annoyance of tracking money:

1. **Receipt scanning.** Upload a photo and Tesseract OCR reads it. A tolerant parser pulls out the shop, date, grand total and line items, repairing common OCR mistakes ("12,5OO", "0il", and thousands separators OCR breaks apart, so "11, 135.00" stays Rs 11,135 and lakh amounts like "1,25,000" read correctly). A bank transfer receipt is read as money sent: the recipient becomes the payee.
2. **Bank statements.** Upload a statement screenshot or PDF and Spendlens lists every payment that left the account, with who received it. Money received (salary, incoming transfers, refunds) is never added; the running balance, Dr/Cr marks and the wording decide which way money moved. Money sent to a shop keeps that shop's category (a transfer to "Chaaye Khana" is Food & Dining), and money sent to a person goes under **Online Transactions**. You review the list, untick or edit anything, and add them all at once. Payments already in Spendlens are flagged.
3. **Automatic categories that learn.** Each expense is categorised by:
   - a rule you taught it, by correcting an earlier expense from the same shop,
   - then a list of well-known Pakistani merchants,
   - then sentence-embedding similarity to category descriptions, so "Chaaye Khana" or "Agha's Supermarket" are filed correctly without any rule.

   Correcting one expense relabels the rest from that merchant.
4. **Ask in plain English.** "How much did I spend on eating out last month?" or "Spending by category since September" becomes a validated query spec, which is compiled into a MongoDB aggregation pipeline. The UI shows both steps.

The dashboard adds budgets with month-end projections, **anomaly detection** (median and MAD per merchant, falling back to the category) and **subscription detection** (same merchant, monthly interval, stable amount) with upcoming due dates.

## Screenshots

| | |
|---|---|
| ![Sign in](docs/screenshots/01-login.png) | ![Insights](docs/screenshots/03-insights.png) |
| ![Scanning](docs/screenshots/04-scanning.png) | ![Scanned receipt](docs/screenshots/05-scan-result.png) |
| ![Ask](docs/screenshots/06-ask.png) | ![Query pipeline](docs/screenshots/07-ask-pipeline.png) |

![Expenses](docs/screenshots/08-expenses.png)

## Tech stack

| Layer | Tech |
|---|---|
| Frontend | React 19, TypeScript, Vite 7, Tailwind CSS v4, Motion (Framer Motion), React Router 7 |
| Backend | Node.js, Express 5, Zod, Multer (in-memory uploads) |
| Auth | bcrypt (cost 12), JWT in an `httpOnly`, `SameSite=Lax` cookie, login rate limiting, generic login errors |
| Database | MongoDB with Mongoose 9 (compound indexes on `user + date` and `user + category + date`), aggregation pipelines |
| AI | Tesseract.js OCR, Transformers.js sentence embeddings (`all-MiniLM-L6-v2`), optional Claude for messy receipts and harder questions |
| Tooling | npm workspaces, Node test runner, GitHub Actions CI, Docker |

## Design decisions worth talking about

- **The language model never writes database queries.** Both the rule parser and Claude produce a small JSON spec. The spec is validated with Zod and then compiled by `buildPipeline()`, which always starts with `$match: { user }` and escapes regex input. Free text can't reach MongoDB as an operator.
- **Robust statistics for anomalies.** Mean and standard deviation are pulled up by the very outliers you are looking for. Median and MAD aren't. Comparing a fuel purchase against cheap rides in the same category was noisy, so expenses are compared against the same merchant's history first.
- **Fixed costs aren't extrapolated.** Budget projections are straight-line for variable spending, but bills and subscriptions are paid once a month, so their projection is what has been paid.
- **Claude is optional.** With `ANTHROPIC_API_KEY` set, low-confidence OCR results and questions the rules can't parse go to Claude (`claude-opus-5-5`, structured JSON output). Refusal fallbacks are enabled (`server-side-fallback-2026-07-01`, `fallbacks: "default"`). Without a key, everything runs locally.

## Claude with your own key

Anyone using the app can turn on the Claude features without a server key: open the **Claude** control in the header, paste an Anthropic API key, and the app checks it with a free API call before saving it. With a key, Claude will read messy receipts and answer harder spending questions.

- The key is kept in the browser (localStorage) until you remove it.
- The browser sends it only to this app's own `/api` routes in an `x-anthropic-key` header. The server uses it for that request only and never stores or logs it.
- Usage is billed to the key owner's Anthropic account. If `ANTHROPIC_API_KEY` is set on the server, Claude is on for everyone.

## Deploy

`render.yaml` describes one free Render web service that runs the API and serves the built React app. In Render choose **New > Blueprint**, pick this repository and paste a MongoDB Atlas connection string for `MONGODB_URI`. The app uses its own database (`spendlens` by default, or `MONGODB_DB`), so several apps can share one cluster.
## Running locally

```bash
npm install
npm run dev          # client on :5173, API on :4000
```

With no `MONGODB_URI`, the server starts an in-memory MongoDB and creates a demo account with about four months of spending. Click **Explore the demo account** on the sign-in page. Sample receipts are in `docs/sample-receipts`, and the Scan page has buttons to try them, including a bank transfer and a bank statement. The OCR language data and the embedding model download on first use and are cached in `server/.cache`.

```bash
npm test             # 16 unit tests: receipt and statement parsing, query compiler, insights
npm run build && npm start
docker build -t spendlens . && docker run -p 4000:4000 -e JWT_SECRET=change-me spendlens
```

`server/.env` (all optional in development):

```
MONGODB_URI=
JWT_SECRET=            # required in production
ANTHROPIC_API_KEY=
```

## API

| Method | Route | Purpose |
|---|---|---|
| POST | `/api/auth/register`, `/api/auth/login`, `/api/auth/logout` | Session cookie auth |
| GET | `/api/auth/me` | Current user |
| GET/POST | `/api/expenses` | List (by month/category) or add; category is inferred if omitted |
| PATCH/DELETE | `/api/expenses/:id` | Edit; changing the category teaches a merchant rule |
| POST | `/api/receipts/scan` | Read an uploaded receipt, transfer receipt or bank statement (image or PDF). Returns a draft expense, or the statement's outgoing payments |
| POST | `/api/expenses/bulk` | Add the payments picked from a statement |
| GET | `/api/summary?month=YYYY-MM` | Totals, categories, daily series, budgets, anomalies, recurring payments |
| PUT | `/api/budgets` | Set monthly budgets per category |
| POST | `/api/ask` | Natural-language question → spec → aggregation → answer |

---

Built by **Muhammad Omer Mustafa** · [GitHub](https://github.com/m-umer-mustafa) · [Portfolio](https://portfolio-zeta-olive-be5w7e5bhg.vercel.app/)
