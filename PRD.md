# GrandWealth — Product Requirements Document

## 1. Purpose and scope

GrandWealth is a personal wealth management dashboard. Users track wallets and transfers, cash flow, budgets, savings, goals, debts, gold, stocks and stock sales, dividends, and recurring transactions in one place. It is a Next.js PWA that installs on the home screen.

The project is GrandWealth. It is built with Next.js 16, React 19, TypeScript 5, Prisma 5, PostgreSQL, NextAuth, TanStack Query, Tailwind CSS 4, Radix UI, Recharts, and optional Groq, Yahoo Finance, Resend, and Upstash Redis integrations. This document summarizes what the app does, how it behaves, and the rules it follows.

---

## 2. Users and plans

### Free
- Dashboard and net worth view
- Wallets, balances, and transfers between wallets
- Transactions and categories
- Settings (budget start day, carry-over and alert switches, JSON backup)
- JSON backup export
- Deterministic in-app assistant commands only

### Pro
- Everything in Free, plus:
  - Budgets (monthly, per category)
  - Recurring transactions
  - Reports (date-range filtering, monthly and category breakdowns, Excel/PDF export)
  - Savings, goals, debts (loans)
  - Gold deposits (buys and sells)
  - Stock holdings, stock sales, and dividends
  - AI monthly analysis
  - Free-form AI chat
- Pro users are capped at 5 Groq invocations per calendar month.

### Pro+
- Everything in Pro, plus:
  - AI budget planner (`/api/budgets/ai-plan`)
  - AI goal planner (`/api/goals/ai-plan`)
- Groq usage is unlimited for Pro+.

### Admin
- Admin console
- Interactive access to Pro and Pro+ features, including unlimited Groq usage
- Independent of the paid `plan` field
- Can view account metrics, search/filter/paginate users, change roles and plans, set subscription status and period end, grant or clear trials, suspend users, delete users, reset passwords, and approve or decline trial requests

### Suspended
- Cannot sign in, load dashboard pages, or call authenticated APIs

Subscription state is read from the database on each request, not trusted from the JWT, so admin changes take effect immediately.

---

## 3. Core concepts

### Budget months
- A user sets a budget start day from 1 to 28 in Settings → Budget settings.
- Every surface in the app uses the same rule: accounts, budgets, analysis, transactions, and net worth all bucket dates by the same budget month.
- A budget month is keyed by the calendar month it starts in, but labelled after the month it ends in. For example, with a start day of 28, the period 28 Aug to 27 Sep is keyed `2026-08` and labelled "Sep 2026".
- The inclusive end of a budget month is 23:59:59.999 on the last day.

### Net worth
- Net worth = wallet balances + gold value + stock value + savings − debt.
- Gold is valued at the latest market price when it can be fetched; otherwise it falls back to cost basis.
- Wallet balances are derived from opening balances, transactions, gold buys/sells, stock buys/sells, and transfers. They are never stored.
- Cash on hand is the total of CASH-type wallets only.
- The dashboard shows a Total Net Wealth hero plus six KPI cards: income, expenses, net cash flow, cash on hand, carried balance, and total assets.
- Savings, gold, and stock movements are transfers between cash and assets, not income or expenses.
- Records marked "already owned" on savings, gold, and stock forms are counted as assets as-is and do not affect wallet balances. Use this for holdings the user had before tracking began.

### Carry-over
- Unused budget rolls into the next month.
- A per-budget `rolloverCap` can limit the carry-over; a null cap means no cap.
- A category with no budget in a month starts a new chain.
- The global `carryOverEnabled` switch turns carry-over off.
- A month's overall deficit (expenses greater than income) also carries into the next month's balance by default, unless the `carryDeficit` switch is off. When it is off, only surpluses carry.

### 50/30/20
- Categories can be classified as NEED (50%), WANT (30%), or SAVINGS (20%).
- The dashboard shows the current month's split.
- Budget planners use the rule to allocate budgets.

---

## 4. Features

### Wallets and transfers
- A user can create wallets of type CASH, BANK, or EWALLET with a name and opening balance.
- Balances are computed from records: opening balance + income − expenses − gold buys + gold sells − stock buys + stock sale proceeds + transferred in − transferred out − transfer fees.
- Transactions, recurring schedules, gold records, stock buys, stock sales, and dividends belong to a wallet. The wallet can be changed or the record edited, and balances update automatically.
- Transfers move money between two different wallets. A transfer fee creates one linked `ADMIN_FEE` expense transaction in the source wallet, so only the fee counts as an expense.
- A wallet can be archived only when its balance is zero. Archived wallets cannot receive new records.
- The default Bank wallet is created on registration and migration.

### Dashboard and reports
- Total Net Wealth hero plus KPI cards for income, expenses, net cash flow, cash on hand, carried balance, and total assets.
- Monthly cash flow chart for the last 13 budget months.
- Wealth breakdown and a reconstructed net-worth history.
- Budget summary with rollover, remaining amounts, over-budget and near-limit indicators.
- 50/30/20 breakdown for the current budget month.
- Latest completed AI monthly analysis, recent transactions, and quick links.
- Reports page with date-range filtering, monthly and category breakdowns, and client-side Excel and PDF export.
- `GET /api/forecast` projects active recurring schedules over the next 30 days.

### Transactions and categories
- CRUD for income and expense transactions: type, category, amount, description, optional notes, date.
- Paginated list with debounced search and type filtering.
- Predefined categories plus per-user custom categories with color and a 50/30/20 `ruleType`.
- CSV export and CSV import, with a template available from the import UI and helper.
- Budget alerts compare a new expense with the category's carry-over-adjusted effective budget for the current budget month.

### Budgets
- Monthly budgets per expense category, stored as `YYYY-MM` month keys.
- Custom budget cycle: the user chooses a start day from 1 to 28.
- Carry-over compounds across the last 13 budget months.
- Deterministic budget plan (`POST /api/budgets/plan`): a Pro feature. It builds a 50/30/20 budget for a target month from the preceding budget month's actual spending and the user's category classifications. Users can preview or apply.
- Budget template (`POST /api/budgets/template`): a Pro feature. It allocates the target month's income using 50/30/20 and weights categories by the previous three months of spending.
- AI budget plan (`POST /api/budgets/ai-plan`): a Pro+ or admin feature. Groq generates a plan from the prior month's actuals. It supports `apply: true` and respects existing budgets marked `canReduce: false`.

### Recurring transactions
- Weekly, monthly, or yearly income or expense schedules with: start date, optional end date, next occurrence, active flag, and an optional link to a savings goal.
- The daily cron materializes every due occurrence, including missed ones, in one database transaction per schedule and advances `nextDate`.
- If a schedule is linked to a goal, each occurrence increments the goal's `savedAmount`.
- Schedules are deactivated once the next occurrence passes `endDate`.
- Skip next advances `nextDate` by one interval without creating a transaction. It deactivates the schedule if that moves past `endDate`.
- Recurring automation is skipped for users without an active Pro or Pro+ plan.

### Savings, goals, and debts
- Bank savings: deposits and withdrawals per named account. Total savings is deposits minus withdrawals. Supports `alreadyOwned` opening balances.
- Savings goals: name, target amount, saved amount, optional target date and color. Supports manual contributions and withdrawals and linked recurring deposits.
- Loans and debts: name, principal, remaining balance, optional interest rate and monthly payment, start date, notes. Total remaining balance reduces net worth.

### Gold
- Buy and sell records with: weight in grams, price per gram, total amount, date, notes, and an `alreadyOwned` flag.
- Portfolio accounting is shared. Buys add weight and cost; sells remove weight and average-cost basis. Overselling is rejected.
- Live price is derived from Yahoo Finance gold futures (`GC=F`) and USD/IDR (`IDR=X`), with a five-minute read cache where used.
- When no live price is available, valuation falls back to cost basis.
- Summary includes held weight, cost basis, average cost per gram, market value, and unrealized P&L.

### Stocks and dividends
- Holdings store: symbol, company name, quantity in lots (1 lot = 100 shares), buy price per lot, optional current price and last update time, date, notes, and `alreadyOwned`.
- Yahoo Finance symbols use the `.JK` suffix for IDX tickers unless the stored symbol already contains a dot.
- Prices are per share and multiplied by 100 per lot for valuation.
- Sells are recorded separately with symbol, lots, price per lot, date, wallet, and notes. Average-cost accounting uses buys and sells; overselling is rejected.
- Prices are refreshed manually through the stocks page and API and by the scheduled cron for active Pro or Pro+ accounts.
- Dividends are recorded per stock and paid into a chosen wallet as a linked income transaction.
- Upcoming dividend estimates infer payment cadence from Yahoo Finance history and project a calendar. Estimates are skipped when data is missing or stale.

### AI analysis, assistant, and alerts
- AI monthly analysis generates a Markdown report for a completed budget month only. It never targets the in-progress month.
- The monthly cron generates reports for active paid accounts.
- Users with Pro access can regenerate a completed month from the Analysis page.
- Regeneration is rate-limited to 3 per minute and consumes the Groq quota for Pro accounts.
- In-app assistant: a floating chat widget with deterministic flows for greetings, help, plan and upgrade questions, feature navigation, adding a transaction, cancelling, and undoing the last transaction it created.
- Unmatched free-form questions are sent to Groq for Pro, Pro+, and admin accounts using a compact snapshot of the current month.
- Free users receive deterministic guidance.
- A missing key or Groq failure falls back to the deterministic reply.
- AI calls are limited to 15 per minute and share the monthly Groq quota.
- Daily email alerts are opt-in per user.
- The digest lists recurring expense bills due within the reminder window (1 to 14 days, default 3) and budgets that reached the warning threshold (50 to 100%, default 80%) of their effective amount.
- `AlertSend` prevents duplicate emails for the same bill occurrence or budget-month alert level.
- Emails go through Resend. Without a key, they are logged to the server console in development and are not recorded as sent.

### Backup and offline support
- JSON backup: Settings → Download backup calls `GET /api/user/export` and downloads `grandwealth-backup-YYYY-MM-DD.json` with `formatVersion: 1`.
- It contains profile, plan, preference fields, and financial records.
- It excludes passwords, auth tables, idempotency keys, and alert bookkeeping.
- Export is one-way. There is no restore or import flow for the backup.
- Offline and PWA: a web app manifest and service worker provide installability and an offline page.
- Client mutations use `apiMutate`, which attaches a unique `Idempotency-Key`.
- Network failures queue the write in `localStorage`. On reconnect, the queue replays.
- Replayed requests that already succeeded are short-circuited server-side.
- 4xx responses are dropped.
- 5xx and network failures are retried.
- Shared server support is wired into the main financial CRUD writes.

### Admin
- `/admin` is protected by `requireAdmin()` and backed by admin-only APIs.
- Administrators can:
  - View account metrics
  - Search, filter, and paginate users
  - Change roles, plans, subscription status, period end, trial flag, and suspension
  - Delete users
  - Reset user passwords
  - Approve or decline trial requests

---

## 5. Financial model rules

### Budget months
- `budgetStartDay` is 1 to 28.
- A budget month key is `YYYY-MM` for the month the period starts in, but it is labelled after the calendar month it ends in.
- `getBudgetMonthRangeInclusive()` returns the true inclusive end used by database queries.
- Completed-month helpers exclude the currently running budget month.
- AI analysis targets the last completed month.

### Cash on hand and wallets
- Each wallet has an opening balance that covers money that existed before tracking began.
- A wallet balance = opening balance + income − expenses − gold buys + gold sells − stock buys + stock sale proceeds + transfers in − transfers out.
- Transfer fees appear as a linked `ADMIN_FEE` expense in the source wallet.
- Cash on hand is the total balance of CASH-type wallets only.
- Records marked `alreadyOwned` are assets but do not affect wallet balances.
- Wallet balances are part of net worth. Cash on hand is shown separately for reference.

### Net worth
- Net worth = gold value + stock value + savings − debt.
- Gold value uses held weight × current price per gram when available, otherwise the cost basis of held gold.
- Stock value uses `quantity × (currentPrice × 100)` when a current price is stored, otherwise `quantity × buyPrice`.
- Savings is cumulative deposits minus withdrawals.
- Debt is the sum of loan remaining balances for loans started by the point in time.
- Cash is intentionally excluded.
- The net-worth history series reconstructs each budget month's cutoff values from records dated on or before that month's end.

### Carry-over and 50/30/20
- Per-category unused budget carries forward and compounds.
- It is a budgeting figure only and never creates a transaction or income.
- Overall monthly balance carry-over is separate.
- 50/30/20 classifies spending categories as NEED (50%), WANT (30%), or SAVINGS (20%).

### Recurring schedules and forecast
- `advanceRecurringDate()` moves a schedule by 7 days, 1 month, or 1 year.
- The daily cron catches up all due occurrences atomically per schedule.
- The 30-day forecast projects active recurring schedules into future events.
- It does not add future-dated one-off transactions again.

---

## 6. Architecture

The app is a Next.js App Router application.

- Browser and PWA: React pages and components, TanStack Query, and an offline queue.
- Next.js App Router: server component page guards, `/api/*` route handlers, `src/lib` business logic, and Vercel Cron.
- PostgreSQL: Prisma 5 with the `@prisma/adapter-pg` driver adapter and a shared `pg` connection pool.
- External services: Yahoo Finance, Groq, Resend, and Upstash Redis.

Key architectural points:

- Framework: Next.js 16 App Router, React 19, TypeScript 5.
- Database access: Prisma 5 with the `@prisma/adapter-pg` driver adapter and a shared `pg` connection pool. `pg` is kept external to the server bundle in `next.config.ts`.
- Route groups: `(dashboard)` holds authenticated pages under a shared shell layout. Each Pro-only module has its own layout calling `requirePro()`. `/admin` calls `requireAdmin()`.
- API handlers: most route handlers are wrapped with `withUser`, `withProUser`, `withAdminOrProPlusUser`, or `withAdminUser`. The wrapper resolves the guard and passes the authenticated `userId` to the handler.
- Auth middleware: `src/middleware.ts` redirects unauthenticated dashboard page requests to `/login?callbackUrl=...`. The dashboard layout calls `requireAccount()` as defense-in-depth. API routes rely on their guards.
- Validation: Zod schemas and `safeParseBody` are used by mutation routes. Invalid JSON or input returns 400 instead of surfacing a Prisma error as 500.
- Client data fetching: TanStack Query for cached API reads and invalidation. `apiGet` handles GET errors. `apiMutate` handles writes, idempotency keys, and offline queueing.
- UI: Tailwind CSS 4, Radix UI primitives, Recharts, Lucide icons, Sonner toasts, and `next-themes` light, dark, and system themes. Destructive actions use a shared Radix confirmation dialog.
- PWA: `public/manifest.json`, icons, and `public/sw.js` provide the installable app shell and offline fallback.
- Security headers: `next.config.ts` sets CSP, HSTS, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, and `Permissions-Policy`.

---

## 7. Data model

The schema is in `prisma/schema.prisma` and uses PostgreSQL. Every user-owned model relates to `User` with `onDelete: Cascade`.

### User
Account, `role` (USER or ADMIN), `plan` (FREE, PRO, or PRO_PLUS), subscription status and period, `isTrial`, `suspended`, `budgetStartDay`, carry-over and alert settings.

### Wallet
User-owned money account: name, type (CASH, BANK, EWALLET), opening balance, archived flag. Unique per user and name.

### Transfer
Moves `amount` from `fromWalletId` to `toWalletId`. Optional `fee` is represented by one linked `ADMIN_FEE` expense transaction in the source wallet.

### StockSale
Stock sell record: symbol, name, lots, price per lot, date, notes, wallet. Linked to the user and wallet.

### TrialRequest
A user's trial request. `status` is PENDING, APPROVED, or DECLINED. Stores an optional user message, an optional admin decision note, the deciding admin id, and decision time.

### IdempotencyKey
Per-user deduplication of replayed writes. Unique on `(userId, key)`. Stores method, path, and creation time.

### Transaction
`type` (INCOME or EXPENSE), category, amount, description, optional notes, date, wallet. Indexed by user and date, user and description, user, type, and date, and user and wallet.

### Category
Per-user category name, type, color, and optional `ruleType` (NEED, WANT, or SAVINGS). Unique per user and name.

### Budget
Category budget for a `YYYY-MM` month. Optional `rolloverCap` and `canReduce` flag. Unique per user, category, and month.

### GoldDeposit
BUY or SELL. Weight in grams, price per gram, total amount, date, `alreadyOwned`, notes.

### Stock
Symbol, name, quantity in lots, buy price per lot, optional current price and update time, date, `alreadyOwned`, notes. Linked to dividends.

### Dividend
Dividend amount, date, notes, linked to a stock and user.

### BankSaving
DEPOSIT or WITHDRAWAL. Account name, amount, date, `alreadyOwned`, notes.

### SavingsGoal
Name, target amount, saved amount, target date, color. Linked to recurring transactions.

### RecurringTransaction
Recurring income or expense schedule. Type, category, amount, description, frequency, start date, optional end date, next date, active flag, optional savings goal link.

### Loan
Name, principal, remaining balance, optional interest rate and monthly payment, start date, notes.

### AiUsage
One row per user per `YYYY-MM` month in which a Groq call was consumed. Unique on `(userId, monthKey)`.

### AlertSend
Deduplication keys for sent email alerts. `key` is `bill:<recurringId>:<YYYY-MM-DD>` or `budget:<month>:<category>:<level>`. Unique on `(userId, key)`.

### MonthlyAnalysis
Persisted Markdown report and metrics per `YYYY-MM` month. Unique on `(userId, month)`. Includes raw data JSON.

### Auth tables
`Account`, `Session`, and `VerificationToken` are the NextAuth/Prisma adapter authentication tables.

---

## 8. API reference

### Rate limits

| Endpoint | Limit | Window |
| --- | --- | --- |
| transactions GET | 60 | 1 minute |
| transactions POST | 30 | 1 minute |
| transactions/import POST | 5 | 1 minute |
| budgets POST | 20 | 1 minute |
| budgets/plan POST | 10 | 1 minute |
| budgets/template POST | 10 | 1 minute |
| budgets/ai-plan POST | 5 | 1 minute |
| savings GET / POST | 60 / 20 | 1 minute |
| gold GET / POST | 60 / 20 | 1 minute |
| stocks GET / POST | 60 / 20 | 1 minute |
| stocks/search GET | 30 | 1 minute |
| categories GET / POST | 60 / 20 | 1 minute |
| recurring-transactions GET / POST | 60 / 20 | 1 minute |
| goals POST | 30 | 1 minute |
| goals/ai-plan POST | 5 | 1 minute |
| loans POST | 30 | 1 minute |
| dividends POST | 30 | 1 minute |
| dividends/upcoming GET | 20 | 1 minute |
| analysis regenerate | 3 | 1 minute |
| wallets GET / POST | 60 / 20 | 1 minute |
| transfers GET / POST | 60 / 30 | 1 minute |
| stocks/sales GET / POST | 60 / 30 | 1 minute |
| auth/register | 5 | 10 minutes |
| auth/forgot-password | 5 | 1 hour |
| auth/reset-password | 10 | 1 hour |
| user/password | 5 | 15 minutes |
| user/account DELETE | 2 | 10 minutes |
| user/trial-request | 3 | 1 hour |

Authenticated limits are keyed by user id. Unauthenticated ones fall back to the client IP. Stored in Upstash Redis when configured; otherwise a local in-memory fallback.

### Wallets and transfers

`GET /api/wallets` returns every wallet with its computed balance plus `totalWalletBalance` and `cashOnHand`.

`POST /api/wallets`, `PATCH /api/wallets/[id]`, `GET/POST /api/transfers`, and `PATCH/DELETE /api/transfers/[id]` manage wallets and transfers.

`GET /api/stocks/sales` and `POST /api/stocks/sales` manage stock sells; `PATCH/DELETE /api/stocks/sales/[id]` edit or remove one.

### Forecast

`GET /api/forecast` projects active recurring schedules over the next 30 days.

### Export

`GET /api/user/export` returns the JSON backup.

---

## 9. Authentication and security

- NextAuth with the Prisma adapter.
- `ADMIN_EMAILS` bootstraps administrators. Matching accounts are promoted on registration and on sign-in.
- Page layouts and API routes read the current account record from the database rather than trusting the JWT's `role` and `plan` claims.
- `src/middleware.ts` redirects unauthenticated dashboard page requests to `/login?callbackUrl=...`.
- The dashboard layout calls `requireAccount()` as defense-in-depth.
- API routes rely on their guards.
- `next.config.ts` sets CSP, HSTS, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, and `Permissions-Policy`.
- `AlertSend` prevents duplicate emails for the same bill occurrence or budget-month alert level.

---

## 10. AI features and quotas

- AI monthly analysis and free-form chat are available to Pro, Pro+, and admins.
- Pro users consume the shared 5-call monthly quota.
- The AI budget planner (`/api/budgets/ai-plan`) and AI goal planner (`/api/goals/ai-plan`) require Pro+ or admin.
- The deterministic budget planner (`/api/budgets/plan`) and template do not call Groq.
- AI calls are limited to 15 per minute.
- Regeneration of a monthly analysis is rate-limited to 3 per minute.
- A missing key or Groq failure falls back to the deterministic reply.

---

## 11. Background jobs

- Daily cron: materializes recurring transactions, advances `nextDate`, deactivates expired schedules, and links occurrences to savings goals.
- Daily cron: sends opt-in daily email alerts.
- Scheduled cron: refreshes stock prices for active Pro or Pro+ accounts.
- Monthly cron: generates AI monthly analysis reports for active paid accounts and expires lapsed trials.
- Vercel Cron schedules are declared in `vercel.json`.

---

## 12. Environment variables

Create a `.env.local` and fill in at minimum:

- `DATABASE_URL` — PostgreSQL
- `AUTH_SECRET` — NextAuth signing secret
- `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` — optional; enables the distributed rate limiter
- `ADMIN_EMAILS` — comma-separated emails granted the admin role on sign-in
- `NEXT_PUBLIC_SITE_URL` — public URL for canonical metadata and alert links

The free-trial length is not an environment variable. It is the `PRO_TRIAL_DAYS` constant in `src/lib/subscription.ts`.

---

## 13. Testing and CI

- Unit tests use Vitest.
- End-to-end tests use Playwright.
- CI runs typecheck, lint, format, coverage, build, and E2E.
- Coverage thresholds are configured in `vitest.config.ts`.

Useful commands:

- `npm test` — run unit tests once
- `npm run test:watch` — run unit tests in watch mode
- `npm run test:coverage` — run unit tests with coverage
- `npm run test:e2e` — run Playwright end-to-end tests
- `npm run lint` — run ESLint
- `npm run format:check` — check Prettier formatting
- `npm run prisma:studio` — open Prisma Studio

---

## 14. Operational notes and limitations

- The app is English-only.
- Amounts are shown in IDR.
- Stock symbols default to the Indonesian exchange (IDX).
- A Next.js PWA can be installed on the home screen. It does not provide native home-screen widgets.
- Wallet opening balances cover money that existed before tracking began, so starting mid-stream does not make a balance negative.
- Wallet balances are calculated from records on every read and are part of net worth. Cash on hand is the CASH-wallet subtotal.
- Subscription state is managed manually by administrators today. There is no online checkout or payment gateway.
- Prices in `src/lib/subscription.ts` (`PRO_PRICE_IDR = 39,000` and `PRO_PLUS_PRICE_IDR = 79,000`) are used for display and the admin "potential MRR" figure, not for billing.
- A free trial lasts `PRO_TRIAL_DAYS = 30` days.
- The backup export is one-way. There is no restore or import flow.

---

## 15. Project structure

```
.
├── prisma/
│   ├── schema.prisma
│   ├── migrations/
│   └── seed.ts
├── public/
├── src/
│   ├── app/
│   │   ├── (dashboard)/
│   │   ├── api/
│   │   ├── login
│   │   ├── register
│   │   ├── forgot-password
│   │   ├── reset-password
│   │   ├── upgrade/
│   │   ├── suspended/
│   │   ├── offline/
│   │   └── page.tsx
│   ├── components/
│   ├── lib/
│   ├── hooks/
│   ├── const/
│   └── types/
├── e2e/
├── .github/workflows/ci.yml
├── next.config.ts
├── vercel.json
└── vitest.config.ts
```

Business-logic modules worth knowing:

| Module | Responsibility |
| --- | --- |
| `budget-months.ts` | Budget-cycle keys, ranges, labels, completed-month helpers |
| `budget-carry-over.ts` | Compounded per-category rollover chains and spent-by-month maps |
| `monthly-balance.ts` | Overall monthly surplus and deficit carry chain |
| `wallets.ts` | Wallet balance, total balance, and cash-on-hand calculations |
| `wallet-access.ts` | Wallet ownership, write checks, and default wallet lookup |
| `stocks.ts` | Stock buy/sell portfolio accounting and oversell checks |
| `wealth-history.ts` | Historical net-worth series |
| `gold.ts` | Gold portfolio cost-basis accounting and oversell validation |
| `prices.ts` | Yahoo Finance gold and stock price fetching |
| `dividends.ts` | Dividend history, cadence inference, projections |
| `budget-planner.ts` | Deterministic budget plan from prior spending |
| `budget-template.ts` | 50/30/20 allocation helper |
| `budget-ai.ts` and `goal-ai.ts` | Groq budget and goal plans |
| `analysis-generator.ts` | Monthly analysis snapshot, Groq prompt, persistence |
| `chat-ai.ts` | Groq chat reply and compact financial snapshot |
| `ai-usage-quota.ts` | Shared monthly Groq quota |
| `recurring.ts` | Recurring schedule application and skipping |
| `alerts.ts` | Daily alert selection, deduplication, email rendering |
| `subscription.ts` | Plan and role entitlements, trial period, feature lists |
| `trial.ts` and `trial-request.ts` | Trial expiry sweep and request workflow |
| `rate-limit.ts` | Upstash sliding window with in-memory fallback |
| `idempotency.ts`, `offline-queue.ts`, `api-mutate.ts` | Offline write queueing and replay deduplication |
| `export.ts` and `csv.ts` | Report exports and CSV helpers |
| `email.ts` | Resend sender with development console fallback |
