# GrandWealth — Project Documentation

GrandWealth is a full-stack personal wealth management dashboard for tracking
cash flow, budgets, savings, goals, debts, gold, stocks, dividends, and
recurring transactions in one place. The interface is English-only, amounts are
shown in IDR, and stock symbols default to the Indonesian exchange (IDX).

It is built as a Next.js App Router application with PostgreSQL, Prisma,
NextAuth, TanStack Query, Tailwind CSS, and optional Groq AI, Yahoo Finance,
Resend, and Upstash Redis integrations.

## Contents

- [Quick start](#quick-start)
- [Plans and access rules](#plans-and-access-rules)
- [Features](#features)
- [Financial model](#financial-model)
- [Architecture](#architecture)
- [Project structure](#project-structure)
- [Data model](#data-model)
- [API reference](#api-reference)
- [Authentication and security](#authentication-and-security)
- [AI features and quotas](#ai-features-and-quotas)
- [Background jobs](#background-jobs)
- [Environment variables](#environment-variables)
- [Testing and CI](#testing-and-ci)
- [Operational notes and limitations](#operational-notes-and-limitations)

## Quick start

Requirements: Node.js 22 (the version used in CI), npm, and PostgreSQL.

```bash
npm install
cp .env.example .env     # fill in DATABASE_URL and AUTH_SECRET at minimum
npm run prisma:migrate   # create/update the database schema in development
npm run prisma:generate  # generate the Prisma client
npm run dev              # http://localhost:3000
```

For a production or CI database, apply committed migrations with:

```bash
npx prisma migrate deploy
```

Optional demo data:

```bash
npm run prisma:seed
```

The seed script deletes existing data first and creates
`demo@example.com` / `demo123456` with sample transactions, budgets, gold,
stocks, and recurring items. Use it only in a disposable development database.

Useful scripts:

| Command                 | Purpose                                         |
| ----------------------- | ----------------------------------------------- |
| `npm run dev`           | Start the development server                    |
| `npm run build`         | Generate Prisma client and build for production |
| `npm run start`         | Serve the production build                      |
| `npm test`              | Run Vitest once                                 |
| `npm run test:coverage` | Run unit tests with coverage thresholds         |
| `npm run test:e2e`      | Run Playwright end-to-end tests                 |
| `npm run lint`          | Run ESLint                                      |
| `npm run format:check`  | Check Prettier formatting                       |
| `npm run prisma:studio` | Open Prisma Studio                              |

## Plans and access rules

Subscriptions are managed manually by administrators today; there is no online
checkout or payment gateway. The prices in `src/lib/subscription.ts`
(`PRO_PRICE_IDR = 39_000`, `PRO_PLUS_PRICE_IDR = 79_000`) are used for display
and the admin "potential MRR" figure, not for billing. A free trial lasts
`PRO_TRIAL_DAYS = 30` days (a code constant, not an environment variable).

| Plan / role   | What it unlocks                                                                                                                                                                                                              |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Free**      | Dashboard and net worth view, wallets and transfers, transactions, categories, settings, JSON backup, deterministic in-app assistant commands                                                                                 |
| **Pro**       | Everything in Free, plus budgets, recurring transactions, reports, savings, goals, debts, gold, stocks and stock sales, dividends, AI monthly analysis, and free-form AI chat. Pro is capped at **5 Groq invocations per calendar month** |
| **Pro+**      | Everything in Pro, plus the AI budget planner and AI goal planner. Groq usage is unlimited                                                                                                                                   |
| **Admin**     | Admin console and interactive access to Pro and Pro+ features, including unlimited Groq usage, independent of the paid `plan` field                                                                                          |
| **Suspended** | Cannot sign in, load dashboard pages, or call authenticated APIs |

Entitlement rules live in `src/lib/subscription.ts`:

- A non-admin needs `plan` `PRO` or `PRO_PLUS`, `subscriptionStatus` `ACTIVE`,
  and no elapsed `currentPeriodEnd` (when one is set). `PRO_PLUS` is a superset
  of `PRO`.
- Admins are never paywalled for Pro features and pass all "admin or Pro+"
  checks. The `isProPlusUser` helper itself remains specific to the paid Pro+
  tier.
- Page layouts and API routes read the current account record from the database
  rather than trusting the JWT's `role` and `plan` claims, so admin changes such
  as suspension, upgrades, or downgrades take effect immediately.
- `ADMIN_EMAILS` bootstraps administrators: matching accounts are promoted on
  registration and on sign-in.
- Background jobs for recurring transactions, stock prices, and monthly analysis
  select accounts with an active `PRO` or `PRO_PLUS` plan, so an admin account
  used to test those jobs also needs an active paid plan.

AI monthly analysis and free-form chat are available to Pro, Pro+, and admins;
Pro users consume the shared 5-call monthly quota. The AI **budget planner**
(`/api/budgets/ai-plan`) and **goal planner** (`/api/goals/ai-plan`) require
Pro+ or admin. The deterministic budget planner (`/api/budgets/plan`) and
template are Pro features and do not call Groq.

## Features

### Dashboard and reports

- Total Net Wealth hero plus KPI cards for income, expenses, net cash flow,
  cash on hand, carried balance, and total assets.
- Wallet balances are part of net worth, and Cash on Hand is the CASH-wallet
  subtotal.
- Monthly cash flow chart for the last 13 budget months, wealth breakdown,
  and a reconstructed net-worth history.
- Budget summary with rollover, remaining amounts, over-budget and near-limit
  indicators; 50/30/20 breakdown for the current budget month.
- Latest completed AI monthly analysis, recent transactions, and quick links.
- Reports page with date-range filtering, monthly and category breakdowns, and
  client-side Excel/PDF export (`xlsx`, `pdf-lib`).
- `GET /api/forecast` projects active recurring schedules over the next 30 days.

### Transactions and categories

- CRUD for income and expense transactions (type, category, amount,
  description, optional notes, date).
- Paginated list with debounced search and type filtering.
- Predefined categories plus per-user custom categories with color and a
  50/30/20 `ruleType` (`NEED`, `WANT`, `SAVINGS`).
- CSV export and CSV import (template available from the import UI/helper).
- Budget alerts compare the new expense with the category's carry-over-adjusted
  effective budget for the current budget month.

### Budgets

- Monthly budgets per expense category, stored as `YYYY-MM` month keys.
- Custom budget cycle: users choose a start day from 1–28. Every page and API
  buckets dates by the same budget month.
- **Carry-over:** unused budget (`effective - spent`) carries into the next
  month and compounds across the last 13 budget months. A per-budget
  `rolloverCap` can limit it. A category with no budget in a month starts a new
  chain. The global `carryOverEnabled` switch turns this off.
- **Carry deficit:** the overall monthly balance chain carries both surpluses
  and deficits by default. When `carryDeficitEnabled` is off, only surpluses
  carry (the running balance floors at zero going into the next month).
- **Deterministic budget plan** (`POST /api/budgets/plan`): Pro. Builds a
  50/30/20 budget for a target month from the preceding budget month's actual
  spending and the user's category classifications; preview or apply.
- **Budget template** (`POST /api/budgets/template`): Pro. Allocates the target
  month's income using 50/30/20 and weights categories by the previous three
  months of spending.
- **AI budget plan** (`POST /api/budgets/ai-plan`): Pro+ or admin. Groq
  generates a plan from the prior month's actuals; supports `apply: true` and
  respects existing budgets marked `canReduce: false`.

### Recurring transactions

- Weekly, monthly, or yearly income/expense schedules with start date, optional
  end date, next occurrence, active flag, and optional link to a savings goal.
- The daily cron materializes every due occurrence (including missed ones) in
  one database transaction per schedule and advances `nextDate`. If a schedule
  is linked to a goal, each occurrence increments the goal's `savedAmount`.
- Schedules are deactivated once the next occurrence passes `endDate`.
- **Skip next** advances `nextDate` by one interval without creating a
  transaction; it deactivates the schedule if that moves past `endDate`.
- Recurring automation is skipped for users without an active Pro/Pro+ plan.

### Savings, goals, and debts

- **Bank savings:** deposits and withdrawals per named account; total savings
  is deposits minus withdrawals. Supports `alreadyOwned` opening balances.
- **Savings goals:** name, target amount, saved amount, optional target date
  and color; manual contributions/withdrawals and linked recurring deposits.
- **Loans/debts:** name, principal, remaining balance, optional interest rate
  and monthly payment, start date, notes. Total remaining balance reduces net
  worth.

### Wallets and transfers

- Wallets have a name, a type (`CASH`, `BANK`, or `EWALLET`), an opening
  balance, and an archived flag. Balances are calculated from records, never
  stored.
- A wallet balance = opening balance + income − expenses − gold buys + gold
  sells − stock buys + stock sale proceeds + transfers in − transfers out.
- Transactions, recurring schedules, gold records, stock buys, stock sales,
  and dividends each belong to a wallet. The wallet can be changed on edit.
- Transfers move money between two different wallets. A fee creates one linked
  `ADMIN_FEE` expense in the source wallet.
- A wallet can be archived only when its balance is zero.

### Gold

- Buy/sell records with weight in grams, price per gram, total amount, date,
  notes, and an `alreadyOwned` flag for pre-existing holdings.
- Shared portfolio accounting (`src/lib/gold.ts`): buys add weight and cost;
  sells remove weight and average-cost basis. Overselling is rejected.
- Live price is derived from Yahoo Finance gold futures (`GC=F`) and USD/IDR
  (`IDR=X`), with a five-minute read cache where used. When no live price is
  available, valuation falls back to cost basis.
- Summary includes held weight, cost basis, average cost per gram, market
  value, and unrealized P&L.

### Stocks and dividends

- Holdings store symbol, company name, quantity in **lots** (1 lot = 100
  shares), buy price per lot, optional current price and last update time, date,
  notes, and `alreadyOwned`.
- Yahoo Finance symbols use the `.JK` suffix for IDX tickers unless the stored
  symbol already contains a dot. Prices are per share and multiplied by 100 per
  lot for valuation.
- Prices are refreshed manually through the stocks page/API and by the
  scheduled cron for active Pro/Pro+ accounts.
- Dividends are recorded per stock. Upcoming dividend estimates infer payment
  cadence from Yahoo Finance history and project a calendar; estimates are
  skipped when data is missing or stale.

### AI analysis, assistant, and alerts

- **AI monthly analysis:** generates a Markdown report for a **completed**
  budget month only (never the in-progress month). The monthly cron generates
  reports for active paid accounts; users with Pro access can regenerate a
  completed month from the Analysis page. Regeneration is rate-limited to 3 per
  minute and consumes the Groq quota for Pro accounts.
- **In-app assistant:** floating chat widget with deterministic flows for
  greetings, help, plan/upgrade questions, feature navigation, adding a
  transaction, cancelling, and undoing the last transaction it created.
  Unmatched free-form questions are sent to Groq for Pro, Pro+, and admin
  accounts using a compact snapshot of the current month; Free users receive
  deterministic guidance. A missing key or Groq failure falls back to the
  deterministic reply. AI calls are limited to 15 per minute and share the
  monthly Groq quota.
- **Daily email alerts:** opt-in per user. The digest lists recurring expense
  bills due within the reminder window (1–14 days, default 3) and budgets that
  reached the warning threshold (50–100%, default 80%) of their effective
  amount. `AlertSend` prevents duplicate emails for the same bill occurrence or
  budget-month alert level. Emails go through Resend; without a key they are
  logged to the server console in development and are not recorded as sent.

### Backup and offline support

- **JSON backup:** Settings → Download backup calls `GET /api/user/export` and
  downloads `grandwealth-backup-YYYY-MM-DD.json` (`formatVersion: 1`). It
  contains profile/plan/preference fields, wallets, transfers, stock sales, and
  financial records, and excludes passwords, auth tables, idempotency keys, and
  alert bookkeeping. Export is one-way; there is no restore/import flow for the
  backup.
- **Offline/PWA:** a web app manifest and service worker provide installability
  and an offline page. Client mutations use `apiMutate`, which attaches a
  unique `Idempotency-Key`. Network failures queue the write in `localStorage`;
  on reconnect the queue replays. Replayed requests that already succeeded are
  short-circuited server-side, 4xx responses are dropped, and 5xx/network
  failures are retried. Shared server support (`src/lib/idempotency.ts`) is
  wired into the main financial CRUD writes.

### Admin

- `/admin` is protected by `requireAdmin()` and backed by admin-only APIs.
- Administrators can view account metrics, search/filter/paginate users, change
  roles/plans/subscription status/period end/trial flag/suspension, delete
  users, reset user passwords, and approve or decline trial requests.
- Approving a trial grants `PRO` for 30 days with `isTrial: true`. Lapsed
  trials are swept back to `FREE` by `expireLapsedTrials`, called from the
  subscription endpoint and housekeeping cron jobs.

## Financial model

All shared calculations live in `src/lib` so pages, APIs, charts, and
AI prompts use the same rules.

### Budget months

Implemented in `src/lib/budget-months.ts`.

- `budgetStartDay` is 1–28. A budget month key is `YYYY-MM` for the month the
  period **starts** in, but it is labelled after the calendar month it **ends**
  in. For example, with a start day of 28, the period 28 Aug–27 Sep is keyed
  `2026-08` and labelled "Sep 2026".
- `getBudgetMonthRangeInclusive()` returns the true inclusive end
  (23:59:59.999) used by database queries.
- Completed-month helpers exclude the currently running budget month; AI
  analysis targets the last completed month.

### Wallets and Cash on hand

Implemented in `src/lib/wallets.ts` and used by the dashboard, wallets page, and
net-worth history.

```text
Wallet balance =
  openingBalance
  + income − expenses
  − gold buys + gold sells
  − stock buys + stock sale proceeds
  + transfers in − transfers out
```

- Each wallet has an opening balance that covers money that existed before
  tracking began.
- Transfer fees are linked `ADMIN_FEE` expense transactions in the source
  wallet, so only the fee counts as an expense.
- Records marked `alreadyOwned` are assets and do not affect wallet balances.
- Cash on hand is the total balance of CASH-type wallets only.

### Net worth

Implemented in `src/lib/wealth-history.ts` and the dashboard/net-worth APIs.

```text
Net Worth = wallet balances + gold value + stock value + savings − debt
```

- Gold value uses held weight × current price per gram when available, otherwise
  the cost basis of held gold.
- Stock value uses `quantity × (currentPrice × 100)` when a current price is
  stored, otherwise `quantity × buyPrice` (buy price is per lot).
- Savings is cumulative deposits minus withdrawals; debt is the sum of loan
  remaining balances for loans started by the point in time.
- Cash is intentionally excluded. The net-worth history series reconstructs
  each budget month's cutoff values from records dated on or before that
  month's end.

### Carry-over and 50/30/20

- Per-category unused budget carries forward and compounds; it is a budgeting
  figure only and never creates a transaction or income. See
  `src/lib/budget-carry-over.ts`.
- Overall monthly balance carry-over is separate; see
  `src/lib/monthly-balance.ts`.
- 50/30/20 classifies spending categories as `NEED` (50%), `WANT` (30%), or
  `SAVINGS` (20%). The dashboard shows the current month's split; planners use
  the rule to allocate budgets.

### Recurring schedules and forecast

- `advanceRecurringDate()` moves a schedule by 7 days, 1 month, or 1 year.
- The daily cron catches up all due occurrences atomically per schedule.
- The 30-day forecast projects active recurring schedules into future events;
  it does not add future-dated one-off transactions again.

## Architecture

```mermaid
flowchart LR
  subgraph Client["Browser / PWA"]
    UI["React pages and components"]
    Query["TanStack Query + offline queue"]
  end

  subgraph App["Next.js App Router"]
    Pages["Server Components<br/>page guards"]
    API["/api/* route handlers<br/>withUser / withProUser / withAdminOrProPlusUser"]
    Lib["src/lib business logic"]
    Cron["Vercel Cron<br/>CRON_SECRET"]
  end

  DB[("PostgreSQL<br/>Prisma + pg")]
  Yahoo["Yahoo Finance"]
  Groq["Groq"]
  Resend["Resend"]
  Redis["Upstash Redis"]

  UI --> Query
  Query --> API
  UI --> Pages
  Pages --> Lib
  API --> Lib
  Cron --> Lib
  Lib --> DB
  Lib --> Yahoo
  Lib --> Groq
  Lib --> Resend
  Lib --> Redis
```

Key architectural points:

- **Framework:** Next.js 16 App Router, React 19, TypeScript 5.
- **Database access:** Prisma 5 with the `@prisma/adapter-pg` driver adapter and
  a shared `pg` connection pool (`src/lib/prisma.ts`). `pg` is kept external to
  the server bundle in `next.config.ts`.
- **Route groups:** `(dashboard)` holds authenticated pages under a shared shell
  layout. Each Pro-only module has its own layout calling `requirePro()`;
  `/admin` calls `requireAdmin()`.
- **API handlers:** almost all route handlers are wrapped with
  `withUser`, `withProUser`, `withAdminOrProPlusUser`, or `withAdminUser` from
  `src/lib/api-handler.ts`. The wrapper resolves the guard and passes the
  authenticated `userId` to the handler. Guards are backed by
  `src/lib/api-access.ts`.
- **Auth middleware:** `src/middleware.ts` redirects unauthenticated dashboard
  page requests to `/login?callbackUrl=…`. The dashboard layout calls
  `requireAccount()` as defense-in-depth; API routes rely on their guards.
- **Validation:** Zod schemas in `src/lib/validation.ts` and `safeParseBody` are
  used by mutation routes. Invalid JSON/input returns 400 instead of surfacing a
  Prisma error as 500.
- **Client data fetching:** TanStack Query for cached API reads and
  invalidation. `apiGet` handles GET errors; `apiMutate` handles writes,
  idempotency keys, and offline queueing.
- **UI:** Tailwind CSS 4, Radix UI primitives, Recharts, Lucide icons, Sonner
  toasts, `next-themes` light/dark/system themes. Destructive actions use a
  shared Radix confirmation dialog.
- **PWA:** `public/manifest.json`, icons, and `public/sw.js` provide the
  installable app shell and offline fallback.
- **Security headers:** `next.config.ts` sets CSP, HSTS, `X-Frame-Options`,
  `X-Content-Type-Options`, `Referrer-Policy`, and `Permissions-Policy`.

## Project structure

```text
.
├── prisma/
│   ├── schema.prisma          # Models, enums, indexes
│   ├── migrations/            # Committed SQL migrations
│   └── seed.ts                # Destructive demo-data seed
├── public/                    # PWA manifest, service worker, icons
├── src/
│   ├── app/
│   │   ├── (dashboard)/       # Authenticated pages and Pro/admin layouts
│   │   ├── api/               # Route handlers (REST endpoints)
│   │   ├── login|register|forgot-password|reset-password/
│   │   ├── upgrade/           # Plan comparison / paywall page
│   │   ├── suspended/         # Suspended-account page
│   │   ├── offline/           # Offline fallback
│   │   └── page.tsx           # Landing/redirect entry
│   ├── components/            # UI primitives, layout, charts, chatbot, settings, forms
│   ├── lib/                   # Business logic, auth, guards, rate limits, exports, AI
│   ├── hooks/                 # Client hooks
│   ├── const/                 # Predefined transaction categories/types
│   └── types/                 # Shared TypeScript declarations
├── e2e/                       # Playwright config, setup, teardown, and specs
├── .github/workflows/ci.yml   # Typecheck, lint, format, coverage, build, E2E
├── next.config.ts             # Build and security-header configuration
├── vercel.json                # Vercel Cron schedules
└── vitest.config.ts           # Unit test and coverage thresholds
```

Business-logic modules worth knowing:

| Module                                                | Responsibility                                                  |
| ----------------------------------------------------- | --------------------------------------------------------------- |
| `budget-months.ts`                                    | Budget-cycle keys, ranges, labels, completed-month helpers      |
| `budget-carry-over.ts`                                | Compounded per-category rollover chains and spent-by-month maps |
| `monthly-balance.ts`                                  | Overall monthly surplus/deficit carry chain                     |
| `wallets.ts`                                          | Wallet balance, total balance, and cash-on-hand calculations    |
| `wallet-access.ts`                                    | Wallet ownership checks, write guards, default wallet lookup    |
| `stocks.ts`                                           | Stock buy/sell accounting, sales, and oversell validation       |
| `wealth-history.ts`                                   | Historical net-worth series                                     |
| `gold.ts`                                             | Gold portfolio cost-basis accounting and oversell validation    |
| `prices.ts`                                           | Yahoo Finance gold/stock price fetching                         |
| `dividends.ts`                                        | Dividend history, cadence inference, projections                |
| `budget-planner.ts`                                   | Deterministic budget plan from prior spending                   |
| `budget-template.ts`                                  | 50/30/20 allocation helper                                      |
| `budget-ai.ts`, `goal-ai.ts`                          | Groq budget and goal plans                                      |
| `analysis-generator.ts`                               | Monthly analysis snapshot, Groq prompt, persistence             |
| `chat-ai.ts`                                          | Groq chat reply and compact financial snapshot                  |
| `ai-usage-quota.ts`                                   | Shared monthly Groq quota                                       |
| `recurring.ts`                                        | Recurring schedule application and skipping                     |
| `alerts.ts`                                           | Daily alert selection, deduplication, email rendering           |
| `subscription.ts`                                     | Plan/role entitlements, trial period, feature lists             |
| `trial.ts`, `trial-request.ts`                        | Trial expiry sweep and request workflow                         |
| `rate-limit.ts`                                       | Upstash sliding window with in-memory fallback                  |
| `idempotency.ts`, `offline-queue.ts`, `api-mutate.ts` | Offline write queueing and replay deduplication                 |
| `export.ts`, `csv.ts`                                 | Report exports and CSV helpers                                  |
| `email.ts`                                            | Resend sender with development console fallback                 |

## Data model

The Prisma schema is in `prisma/schema.prisma` (PostgreSQL). Every user-owned
model relates to `User` with `onDelete: Cascade`.

| Model                                     | Purpose and notable fields                                                                                                                                                                    |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `User`                                    | Account, `role` (`USER`/`ADMIN`), `plan` (`FREE`/`PRO`/`PRO_PLUS`), subscription status/period, `isTrial`, `suspended`, `budgetStartDay`, carry-over and alert settings |
| `Wallet`                                  | User-owned money account: name, `type` (`CASH`/`BANK`/`EWALLET`), opening balance, archived flag; unique per user and name                                                                     |
| `Transfer`                                | Moves `amount` between two wallets; optional `fee` is one linked `ADMIN_FEE` expense transaction in the source wallet                                                                        |
| `StockSale`                               | Stock sell record: symbol, name, lots, price per lot, date, notes, wallet                                                                                                                      |
| `TrialRequest`                            | User's trial request: `status` (`PENDING`/`APPROVED`/`DECLINED`), message, decision note, deciding admin id/time                                                                              |
| `IdempotencyKey`                          | Per-user deduplication of replayed writes: unique `(userId, key)`, method, path, creation time                                                                                                |
| `Transaction`                             | `type` (`INCOME`/`EXPENSE`), category, amount, description, optional notes, date, wallet; indexed by user/date/type                                                                           |
| `Category`                                | Per-user category name/type/color and optional `ruleType` (`NEED`/`WANT`/`SAVINGS`); unique per user and name                                                                                 |
| `Budget`                                  | Category budget for a `YYYY-MM` month, optional `rolloverCap`, `canReduce` flag; unique per user/category/month                                                                               |
| `GoldDeposit`                             | `BUY`/`SELL`, weight in grams, price per gram, total amount, date, `alreadyOwned`, notes                                                                                                      |
| `Stock`                                   | Symbol, name, quantity in lots, buy price per lot, optional current price and update time, date, `alreadyOwned`, notes                                                                        |
| `Dividend`                                | Dividend amount, date, notes, linked to a stock and user                                                                                                                                      |
| `BankSaving`                              | `DEPOSIT`/`WITHDRAWAL`, account name, amount, date, `alreadyOwned`, notes                                                                                                                     |
| `SavingsGoal`                             | Name, target amount, saved amount, target date, color                                                                                                                                         |
| `RecurringTransaction`                    | Recurring income/expense schedule: type, category, amount, description, frequency, start/end/next date, active flag, optional savings goal link                                               |
| `Loan`                                    | Name, principal, remaining balance, optional interest rate/monthly payment, start date, notes                                                                                                 |
| `AiUsage`                                 | One row per user per `YYYY-MM` month in which a Groq call was consumed; unique `(userId, monthKey)`                                                                                           |
| `AlertSend`                               | Deduplication keys for sent email alerts (`bill:…` or `budget:…`); unique `(userId, key)`                                                                                                     |
| `MonthlyAnalysis`                         | Persisted Markdown report and metrics per `YYYY-MM` month; unique `(userId, month)`, includes raw data JSON                                                                                   |
| `Account`, `Session`, `VerificationToken` | NextAuth/Prisma adapter authentication tables                                                                                                                                                 |

Enums: `Role`, `Plan`, `SubscriptionStatus`, `TrialRequestStatus`,
`TransactionType`, `RuleType`, `GoldType`, `RecurringFrequency`, `SavingType`.

## API reference

All endpoints return JSON unless noted. Access labels:

- **Public** — no session required (rate limits/other checks may still apply)
- **User** — any signed-in, non-suspended account
- **Pro** — active Pro/Pro+ account or admin
- **Pro+** — active Pro+ account or admin
- **Admin** — administrator only
- **Cron** — `Authorization: Bearer <CRON_SECRET>`

### Authentication and user account

| Method     | Endpoint                    | Access | Purpose                                                               |
| ---------- | --------------------------- | ------ | --------------------------------------------------------------------- |
| `POST`     | `/api/auth/register`        | Public | Create an email/password account; returns a session-compatible result |
| `GET/POST` | `/api/auth/[...nextauth]`   | Public | NextAuth sign-in, callback, and session handlers                      |
| `POST`     | `/api/auth/forgot-password` | Public | Request a password-reset email                                        |
| `POST`     | `/api/auth/reset-password`  | Public | Complete a password reset with a token                                |
| `GET`      | `/api/user/subscription`    | User   | Live role/plan/trial status; sweeps lapsed trials                     |
| `PATCH`    | `/api/user/password`        | User   | Change or set a password                                              |
| `DELETE`   | `/api/user/account`         | User   | Permanently delete the account and cascaded data                      |
| `GET`      | `/api/user/export`          | User   | Download the JSON backup                                              |
| `GET`      | `/api/user/budget-settings` | User   | Read start day and carry-over switches                                |
| `PATCH`    | `/api/user/budget-settings` | User   | Update start day and carry-over switches                              |
| `GET`      | `/api/user/alerts`          | User   | Read daily alert preferences                                          |
| `PATCH`    | `/api/user/alerts`          | User   | Update alert opt-in, reminder window, and budget threshold            |
| `GET`      | `/api/user/trial-request`   | User   | Read trial eligibility/request state                                  |
| `POST`     | `/api/user/trial-request`   | User   | Submit a Pro trial request and notify admins                          |

### Admin

| Method   | Endpoint                               | Access | Purpose                                            |
| -------- | -------------------------------------- | ------ | -------------------------------------------------- |
| `GET`    | `/api/admin/overview`                  | Admin  | Account and subscription metrics                   |
| `GET`    | `/api/admin/users`                     | Admin  | List/search/filter/paginate users                  |
| `PATCH`  | `/api/admin/users/[id]`                | Admin  | Update role, plan, subscription, trial, suspension |
| `DELETE` | `/api/admin/users/[id]`                | Admin  | Delete a user                                      |
| `POST`   | `/api/admin/users/[id]/reset-password` | Admin  | Reset a user's password                            |
| `GET`    | `/api/admin/trial-requests`            | Admin  | List trial requests                                |
| `PATCH`  | `/api/admin/trial-requests/[id]`       | Admin  | Approve or decline a trial request                 |

### Dashboard, reports, and health

| Method | Endpoint         | Access | Purpose                                                               |
| ------ | ---------------- | ------ | --------------------------------------------------------------------- |
| `GET`  | `/api/dashboard` | User   | Aggregated dashboard payload (KPIs, charts, budget, 50/30/20, recent) |
| `GET`  | `/api/net-worth` | User   | Net-worth history series; `months` clamped to 3–36 (default 12)       |
| `GET`  | `/api/forecast`  | Pro    | 30-day recurring cash-flow projection                                 |
| `GET`  | `/api/reports`   | Pro    | Report data for a selected period                                     |
| `GET`  | `/api/health`    | Public | Database/auth/env health check; 200 when healthy, 503 when degraded   |

### Transactions and categories

| Method         | Endpoint                   | Access | Purpose                                     |
| -------------- | -------------------------- | ------ | ------------------------------------------- |
| `GET`          | `/api/transactions`        | User   | Paginated, searchable, type-filterable list |
| `POST`         | `/api/transactions`        | User   | Create a transaction                        |
| `PATCH/DELETE` | `/api/transactions/[id]`   | User   | Update or delete an owned transaction       |
| `GET`          | `/api/transactions/export` | User   | Export transactions as CSV                  |
| `POST`         | `/api/transactions/import` | User   | Import transactions from CSV                |
| `GET`          | `/api/categories`          | User   | List custom categories                      |
| `POST`         | `/api/categories`          | User   | Create a custom category                    |
| `PATCH/DELETE` | `/api/categories/[id]`     | User   | Update or delete a custom category          |

### Budgets and recurring transactions

| Method         | Endpoint                                | Access | Purpose                                                        |
| -------------- | --------------------------------------- | ------ | -------------------------------------------------------------- |
| `GET`          | `/api/budgets`                          | Pro    | Budgets for a month                                            |
| `POST`         | `/api/budgets`                          | Pro    | Create/update budgets                                          |
| `PATCH/DELETE` | `/api/budgets/[id]`                     | Pro    | Update or delete a budget                                      |
| `GET`          | `/api/budgets/summary`                  | Pro    | Budget summary and carry-over adjusted figures                 |
| `GET`          | `/api/budgets/rollover-history`         | Pro    | Carry-over history across months                               |
| `GET`          | `/api/budgets/spent-by-month`           | User   | Expense totals per category/month (used by transactions)       |
| `POST`         | `/api/budgets/plan`                     | Pro    | Deterministic 50/30/20 plan from prior-month spending          |
| `POST`         | `/api/budgets/template`                 | Pro    | 50/30/20 template from target-month income and 3-month history |
| `POST`         | `/api/budgets/ai-plan`                  | Pro+   | Groq-generated budget plan (optional apply)                    |
| `GET`          | `/api/recurring-transactions`           | Pro    | List schedules                                                 |
| `POST`         | `/api/recurring-transactions`           | Pro    | Create a schedule                                              |
| `PATCH/DELETE` | `/api/recurring-transactions/[id]`      | Pro    | Update or delete a schedule                                    |
| `POST`         | `/api/recurring-transactions/[id]/skip` | Pro    | Skip the next occurrence                                       |

### Savings, goals, debts, gold, and stocks

| Method              | Endpoint                    | Access | Purpose                                               |
| ------------------- | --------------------------- | ------ | ----------------------------------------------------- |
| `GET`               | `/api/savings`              | Pro    | List savings activity and summary                     |
| `POST`              | `/api/savings`              | Pro    | Record a deposit/withdrawal                           |
| `PATCH/DELETE`      | `/api/savings/[id]`         | Pro    | Update or delete a saving record                      |
| `GET`               | `/api/goals`                | Pro    | List savings goals                                    |
| `POST`              | `/api/goals`                | Pro    | Create a goal                                         |
| `PATCH/POST/DELETE` | `/api/goals/[id]`           | Pro    | Update, contribute to/withdraw from, or delete a goal |
| `POST`              | `/api/goals/ai-plan`        | Pro+   | Groq plan to reach a goal by a deadline               |
| `GET`               | `/api/loans`                | Pro    | List loans/debts                                      |
| `POST`              | `/api/loans`                | Pro    | Create a loan                                         |
| `PATCH/DELETE`      | `/api/loans/[id]`           | Pro    | Update, pay down, or delete a loan                    |
| `GET`               | `/api/gold`                 | Pro    | Gold records and portfolio summary                    |
| `POST`              | `/api/gold`                 | Pro    | Record a gold buy/sell                                |
| `PATCH/DELETE`      | `/api/gold/[id]`            | Pro    | Update or delete a gold record                        |
| `GET`               | `/api/gold/price`           | Pro    | Current gold price in IDR                             |
| `GET`               | `/api/stocks`               | Pro    | Holdings and portfolio summary                        |
| `POST`              | `/api/stocks`               | Pro    | Add a stock holding                                   |
| `PATCH/DELETE`      | `/api/stocks/[id]`          | Pro    | Update or delete a holding                            |
| `GET`               | `/api/stocks/search`        | Pro    | Search Yahoo Finance for symbols                      |
| `POST`              | `/api/stocks/update-prices` | Pro    | Refresh prices for the user's holdings                |
| `GET`               | `/api/dividends`            | Pro    | List recorded dividends                               |
| `POST`              | `/api/dividends`            | Pro    | Record a dividend                                     |
| `PATCH/DELETE`      | `/api/dividends/[id]`       | Pro    | Update or delete a dividend                           |
| `GET`               | `/api/dividends/upcoming`   | Pro    | Estimated upcoming dividend calendar                  |

### Wallets, transfers, and stock sales

| Method          | Endpoint                    | Access | Purpose                                              |
| --------------- | --------------------------- | ------ | ---------------------------------------------------- |
| `GET`           | `/api/wallets`              | User   | List wallets with balances, total balance, cash      |
| `POST`          | `/api/wallets`              | User   | Create a wallet                                      |
| `PATCH`         | `/api/wallets/[id]`         | User   | Update or archive a wallet                           |
| `GET`           | `/api/transfers`            | User   | List recent transfers                                |
| `POST`          | `/api/transfers`            | User   | Create a transfer (fee creates an expense)           |
| `PATCH/DELETE`  | `/api/transfers/[id]`       | User   | Update or delete a transfer                          |
| `GET`           | `/api/stocks/sales`         | Pro    | List stock sales                                     |
| `POST`          | `/api/stocks/sales`         | Pro    | Record a stock sale                                  |
| `PATCH/DELETE`  | `/api/stocks/sales/[id]`    | Pro    | Update or delete a stock sale                        |

### AI, assistant, and cron

| Method   | Endpoint                     | Access | Purpose                                                         |
| -------- | ---------------------------- | ------ | --------------------------------------------------------------- |
| `GET`    | `/api/analysis`              | Pro    | List analyses or fetch one month's analysis (`?month=YYYY-MM`)  |
| `POST`   | `/api/analysis`              | Pro    | Regenerate a completed budget month's analysis (Groq quota)     |
| `POST`   | `/api/chat`                  | User   | In-app assistant (deterministic; free-form Groq for paid plans) |
| `GET`    | `/api/cron/apply-recurring`  | Cron   | Materialize due recurring transactions                          |
| `GET`    | `/api/cron/update-prices`    | Cron   | Expire trials and refresh stock prices for active paid users    |
| `GET`    | `/api/cron/monthly-analysis` | Cron   | Generate last-completed-month analyses for active paid users    |
| `GET`    | `/api/cron/daily-alerts`     | Cron   | Send opt-in daily alert digests                                 |

### Example requests and responses

Values below are illustrative. Authenticated examples assume a valid NextAuth
session cookie.

#### Register an account

`POST /api/auth/register` — public, rate-limited.

```http
POST /api/auth/register
Content-Type: application/json

{
  "name": "Ayu",
  "email": "ayu@example.com",
  "password": "secret123"
}
```

Response (`200 OK`):

```json
{
  "success": true
}
```

#### List transactions

`GET /api/transactions` — User. The `month` filter follows the user's budget
month boundaries. Omitting `page` still returns the first page (default 50).

```http
GET /api/transactions?month=2026-11&type=EXPENSE&page=1&pageSize=2
```

Response (`200 OK`):

```json
{
  "data": [
    {
      "id": "tx_01",
      "type": "EXPENSE",
      "category": "FOOD",
      "amount": 45000,
      "description": "Lunch",
      "notes": null,
      "date": "2026-11-18T05:00:00.000Z"
    }
  ],
  "pagination": {
    "page": 1,
    "pageSize": 2,
    "total": 1,
    "totalPages": 1,
    "hasMore": false
  },
  "summary": {
    "totalIncome": 0,
    "totalExpenses": 45000,
    "carryOver": {
      "carryIn": 0,
      "netCashflow": -45000,
      "carriedBalance": -45000
    }
  }
}
```

#### Create a transaction

`POST /api/transactions` — User. `Idempotency-Key` is optional and makes
replayed writes safe.

```http
POST /api/transactions
Content-Type: application/json
Idempotency-Key: 4f0c2b1e-7a5d-4f6e-9a8b-1234567890ab

{
  "type": "EXPENSE",
  "category": "FOOD",
  "amount": 45000,
  "description": "Lunch",
  "date": "2026-12-17"
}
```

Response (`201 Created`):

```json
{
  "id": "tx_01",
  "type": "EXPENSE",
  "category": "FOOD",
  "amount": 45000,
  "description": "Lunch",
  "date": "2026-12-17T00:00:00.000Z"
}
```

#### Create or update a budget

`POST /api/budgets` — Pro. Posting an existing category/month updates it and
returns `200`; a new budget returns `201`.

```http
POST /api/budgets
Content-Type: application/json

{
  "categoryName": "FOOD",
  "amount": 1500000,
  "month": "2026-12",
  "rolloverCap": null,
  "canReduce": true
}
```

Response (`201 Created`):

```json
{
  "id": "budget_01",
  "categoryName": "FOOD",
  "amount": 1500000,
  "month": "2026-12",
  "rolloverCap": null,
  "canReduce": true
}
```

#### Regenerate a monthly AI analysis

`POST /api/analysis` — Pro, Pro+, or admin. Only completed budget months are
allowed. A Pro account consumes one of its 5 monthly Groq calls; Pro+ and
admins get `limit: 0` (unlimited) and a sentinel `remaining` value.

```http
POST /api/analysis
Content-Type: application/json

{
  "month": "2026-11"
}
```

Response (`200 OK`; `summary` and `rawData` truncated):

```json
{
  "message": "Analysis regenerated successfully",
  "analysis": {
    "summary": "## Monthly Summary\n...",
    "totalIncome": 10000000,
    "totalExpenses": 6500000,
    "netSavings": 3500000,
    "savingsRate": 35,
    "topCategory": "FOOD",
    "topCategoryAmount": 1800000,
    "stockValue": 2500000,
    "goldValue": 4000000,
    "budgetCount": 5,
    "overBudgetCount": 1,
    "transactionCount": 42,
    "rawData": { "month": "2026-11" }
  },
  "quota": {
    "remaining": 4,
    "resetAt": "2027-01-01T00:00:00.000Z",
    "limit": 5
  }
}
```

#### Ask the assistant

`POST /api/chat` — User. Deterministic commands never call Groq and work on
Free. Unmatched questions call Groq on Pro, Pro+, and admin accounts (Pro
shares the 5-call monthly quota); Free falls back to built-in guidance.

```http
POST /api/chat
Content-Type: application/json

{
  "messages": [{ "role": "user", "content": "help" }]
}
```

Response (`200 OK`, deterministic Free response):

```json
{
  "kind": "help",
  "message": "GrandWealth has two free features:\n\n• [Dashboard & net worth](/dashboard)\n• [Transactions](/transactions)\n\nFor features like budgets, gold, stocks, and reports, you can upgrade to Pro. Type a feature name to try opening it.",
  "suggestions": ["What is Pro?", "Upgrade", "Dashboard", "Transactions"],
  "_state": {
    "flow": "help"
  }
}
```

#### Generate an AI budget plan

`POST /api/budgets/ai-plan` — Pro+ or admin. Regular Pro accounts receive
`403 {"error":"Pro+ subscription required"}`. Pass `"apply": true` to upsert
the plan; the default is preview only.

```http
POST /api/budgets/ai-plan
Content-Type: application/json

{
  "month": "2026-12",
  "apply": false,
  "maxTotalBudget": 5000000
}
```

Response (`200 OK`, Pro+ unlimited quota shown):

```json
{
  "applied": false,
  "plan": {
    "month": "2026-12",
    "sourceMonth": "2026-11",
    "summary": "Keep food spending near last month's level.",
    "totalIncome": 10000000,
    "totalExpenses": 6500000,
    "totalBudgeted": 4500000,
    "budgets": [
      { "categoryName": "FOOD", "amount": 1800000, "reason": null }
    ]
  },
  "quota": {
    "remaining": 9007199254740991,
    "resetAt": "2027-01-01T00:00:00.000Z",
    "limit": 0
  }
}
```

### Rate limits

Limits are enforced through `src/lib/rate-limit.ts`. With
`UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` set, the limiter uses
Upstash Redis and works across serverless instances. Otherwise it falls back to
an in-memory, per-instance store.

| Endpoint / action                            | Limit   | Window     |
| -------------------------------------------- | ------- | ---------- |
| `POST /api/auth/register`                    | 5       | 10 minutes |
| Sign-in attempts (IP)                        | 30      | 10 minutes |
| Sign-in attempts (per account/email)         | 10      | 15 minutes |
| `POST /api/auth/forgot-password`             | 5       | 1 hour     |
| `POST /api/auth/reset-password`              | 10      | 1 hour     |
| `PATCH /api/user/password`                   | 5       | 15 minutes |
| `DELETE /api/user/account`                   | 2       | 10 minutes |
| `POST /api/user/trial-request`               | 3       | 1 hour     |
| `GET /api/user/export`                       | 5       | 10 minutes |
| `GET /api/transactions`                      | 60      | 1 minute   |
| `POST /api/transactions`                     | 30      | 1 minute   |
| `POST /api/transactions/import`              | 5       | 1 minute   |
| `GET /api/categories` / `POST`               | 60 / 20 | 1 minute   |
| `POST /api/budgets`                          | 20      | 1 minute   |
| `POST /api/budgets/plan`                     | 10      | 1 minute   |
| `POST /api/budgets/template`                 | 10      | 1 minute   |
| `POST /api/budgets/ai-plan`                  | 5       | 1 minute   |
| `GET` / `POST /api/gold`                     | 60 / 20 | 1 minute   |
| `GET` / `POST /api/stocks`                   | 60 / 20 | 1 minute   |
| `GET /api/stocks/search`                     | 30      | 1 minute   |
| `GET` / `POST /api/savings`                  | 60 / 20 | 1 minute   |
| `GET` / `POST /api/recurring-transactions`   | 60 / 20 | 1 minute   |
| `POST /api/recurring-transactions/[id]/skip` | 30      | 1 minute   |
| `GET /api/dividends/upcoming`                | 20      | 1 minute   |
| `POST /api/dividends`                        | 30      | 1 minute   |
| `POST /api/goals`                            | 30      | 1 minute   |
| `POST /api/goals/ai-plan`                    | 5       | 1 minute   |
| `POST /api/loans`                            | 30      | 1 minute   |
| `POST /api/analysis` (regenerate)            | 3       | 1 minute   |
| `POST /api/chat` (Groq calls)                | 15      | 1 minute   |
| `GET/POST /api/wallets`                      | 60 / 20 | 1 minute   |
| `GET/POST /api/transfers`                    | 60 / 30 | 1 minute   |
| `GET/POST /api/stocks/sales`                 | 60 / 30 | 1 minute   |

Authenticated limits are keyed by user ID (or IP for endpoints that pass the
request); unauthenticated limits use the client IP. Rate-limited responses
return `429` and, where implemented, a `Retry-After` header.

## Authentication and security

- **Credentials auth:** email/password via NextAuth v5 beta (Credentials
  provider, JWT session strategy). Passwords are hashed with `bcryptjs`.
  Registration normalizes email to lowercase; sign-in is case-insensitive.
- **Reset flow:** `forgot-password` emails a time-limited reset link through
  Resend; without `RESEND_API_KEY` the email is logged to the server console.
- **Sessions:** the JWT contains `id`, `role`, and `plan` as UI hints. Every
  protected API/server authorization path calls `auth()` / the access guards,
  which load the current user from the database and reject missing or suspended
  accounts. A per-request React `cache` collapses repeated account lookups.
- **Page protection:** middleware handles unauthenticated redirects for
  dashboard paths with a `callbackUrl`; `(dashboard)/layout.tsx` calls
  `requireAccount()`; module layouts call `requirePro()` or `requireAdmin()`.
- **Middleware exclusions:** `/api/auth`, `/api/cron`, Next static/image assets,
  public pages (`/login`, `/register`, `/forgot-password`, `/reset-password`,
  `/offline`), `robots.txt`, `sitemap.xml`, and `/` are outside the dashboard
  redirect matcher. API routes rely on their own guards.
- **Ownership:** resource queries and mutations are scoped by the authenticated
  `userId`; `[id]` handlers verify ownership before update/delete.
- **Cron auth:** cron routes fail closed with 500 when `CRON_SECRET` is missing.
  They accept only `Authorization: Bearer <secret>` (no query-string secret)
  and compare it in constant time.
- **Input validation and idempotency:** Zod validates inputs on routes that
  use the shared `safeParseBody` helper; `Idempotency-Key` is accepted on major
  CRUD writes and recorded only after a successful write.
- **Headers and CSP:** configured globally in `next.config.ts`. Production drops
  `'unsafe-eval'` from `script-src`. Connect sources allow self, Yahoo Finance
  quote hosts, and the Groq API.
- **Admin bootstrap:** `ADMIN_EMAILS` is a comma-separated list; matching
  emails are promoted at registration and sign-in. Keep it limited to intended
  administrator addresses.

## AI features and quotas

Groq access is configured with `GROQ_API_KEY`. The optional `GROQ_MODEL`
overrides the default model (`openai/gpt-oss-120b`).

Groq-powered features:

- monthly analysis generation/regeneration (`/api/analysis` and the cron),
- AI budget planner (`/api/budgets/ai-plan`),
- AI goal planner (`/api/goals/ai-plan`),
- free-form replies in the in-app assistant (`/api/chat`).

Quota behavior (`src/lib/ai-usage-quota.ts`):

- **Pro accounts:** 5 Groq invocations per **calendar month** across all
  Groq-powered endpoints. Usage is one `AiUsage` row per consumed invocation.
- **Pro+ accounts and admins:** unlimited (`limit: 0`, remaining serialized as
  `Number.MAX_SAFE_INTEGER`).
- Quota is checked before calling Groq and consumed only after a successful
  call, so failures before generation do not burn quota.
- Quota exhaustion returns `429` with `Retry-After` and `X-GroqQuota-*` headers
  on the analysis/planner endpoints; chat replies with a quota message and
  keeps deterministic commands available.
- The monthly-analysis cron is server-initiated and not subject to the per-user
  quota. It requires `GROQ_API_KEY` and returns 500 if it is missing.
- Deterministic assistant commands never call Groq and still work for Free
  accounts, when the key is missing, or when Groq fails.

## Background jobs

`vercel.json` defines Vercel Cron jobs. Schedules are in UTC:

| Job                          | Schedule expression | Intended behavior                                                                                                               |
| ---------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `/api/cron/update-prices`    | `15 2 * * *`        | Morning IDX price refresh (09:15 WIB); also sweeps lapsed trials                                                                |
| `/api/cron/update-prices`    | `0 9 * * *`         | Market-close price refresh (16:00 WIB)                                                                                          |
| `/api/cron/apply-recurring`  | `30 0 * * *`        | Materialize due recurring transactions (07:30 WIB)                                                                              |
| `/api/cron/daily-alerts`     | `0 1 * * *`         | Send opt-in daily email digests (08:00 WIB), after recurring application                                                        |
| `/api/cron/monthly-analysis` | `30 23 28-31 * *`   | Generate last-completed-month AI analyses near month end (23:30 UTC, days 28–31; repeated runs target the same completed month) |

All cron endpoints require `CRON_SECRET` and fail closed without it. For an
external scheduler, call each endpoint with
`Authorization: Bearer <CRON_SECRET>`; do not put the secret in the URL.

Manual operational checks can use `GET /api/health`, which verifies database
connectivity plus `AUTH_SECRET` and `DATABASE_URL`, and reports configuration
status for `CRON_SECRET` and `GROQ_API_KEY`.

## Environment variables

| Variable                   | Required    | Purpose                                                                                                              |
| -------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`             | Yes         | PostgreSQL connection string                                                                                         |
| `AUTH_SECRET`              | Yes         | NextAuth signing/encryption secret; generate with `openssl rand -base64 32`                                          |
| `NEXTAUTH_URL`             | Recommended | Public application URL for auth redirects in the provided template                                                   |
| `AUTH_URL`                 | Optional    | Fallback base URL for password-reset links when `NEXTAUTH_URL` is unset; NextAuth also recognizes it                 |
| `NEXT_PUBLIC_SITE_URL`     | Recommended | Canonical/public URL for metadata, sitemap, and alert links (defaults to `http://localhost:3000`) |
| `CRON_SECRET`              | Production  | Shared bearer secret for all `/api/cron/*` endpoints                                                                 |
| `GROQ_API_KEY`             | Optional    | Enables Groq analysis, planners, and free-form chat; cron analysis fails without it                                  |
| `GROQ_MODEL`               | Optional    | Overrides the default Groq model                                                                                     |
| `RESEND_API_KEY`           | Optional    | Sends password-reset and daily-alert emails through Resend; without it emails log to console                         |
| `EMAIL_FROM`               | Optional    | Verified sender address; defaults to `GrandWealth <onboarding@resend.dev>`                                           |
| `UPSTASH_REDIS_REST_URL`   | Production  | Upstash Redis REST URL for distributed rate limiting                                                                 |
| `UPSTASH_REDIS_REST_TOKEN` | Production  | Upstash Redis REST token                                                                                             |
| `ADMIN_EMAILS`             | Optional    | Comma-separated emails auto-promoted to `ADMIN` on registration/sign-in                                              |

Not environment variables:

- Trial length is `PRO_TRIAL_DAYS = 30` in `src/lib/subscription.ts`.
- Plan prices are `PRO_PRICE_IDR` and `PRO_PLUS_PRICE_IDR` in the same file.
- Existing-install migrations are managed through Prisma; `prisma migrate deploy`
  is the production path.

## Testing and CI

### Unit and integration tests

Vitest uses `happy-dom`, includes `src/**/*.test.{ts,tsx}`, and places tests
next to the code in `__tests__` directories and route folders. Coverage is
measured over `src/lib/**` only (components, routes, and generated code are
excluded) with thresholds of 70% statements, 63% branches, 70% functions, and
70% lines.

```bash
npm test
npm run test:coverage
```

### End-to-end tests

Playwright config: `e2e/playwright.config.ts`. Specs live in `e2e/tests/`:

- authentication flow
- budgets form
- budget cycle
- subscription flow
- combobox clear behavior

E2E tests run against a real PostgreSQL database with migrations applied and
real app processes/accounts. `auth.setup.ts` creates the authenticated storage
state; `global-teardown.ts` removes `@test.grandwealth.app` test accounts. The
config starts `npm run dev` locally or `npm start` in CI unless `BASE_URL`
points at an already-running server. Tests run serially (`workers: 1`).

```bash
npm run test:e2e
npm run test:e2e:headed
npm run test:e2e:ui
```

### CI pipeline

`.github/workflows/ci.yml` runs on pushes to `main` and on pull requests:

- **verify:** install, Prisma generate, `tsc --noEmit`, ESLint, Prettier check,
  coverage with thresholds, and `npm run build`.
- **e2e:** PostgreSQL 16 service, `prisma migrate deploy`, Chromium install,
  production build, then Playwright.

The verify job uses dummy database/auth environment values because unit tests
mock Prisma and the build renders data-backed routes dynamically.

## Operational notes and limitations

- **No online billing:** plans, trials, and subscription periods are set by
  administrators. There is no checkout, invoice, or webhook integration.
- **Rate limiter fallback:** without Upstash, limits are in-memory and
  per-instance, so they are not reliable across serverless instances.
- **Email provider:** without `RESEND_API_KEY`, password-reset emails and alert
  digests are only logged to the server console; alert sends are not recorded
  unless Resend accepts them.
- **AI provider:** Groq is optional for the user-facing chat/planners (they
  degrade or return errors), but `/api/cron/monthly-analysis` explicitly fails
  if `GROQ_API_KEY` is absent. Model availability can change independently of
  the app.
- **Backup is one-way:** the JSON export cannot be restored through the app, and
  it intentionally omits secret/auth fields.
- **Offline queue scope:** reads are never queued; offline mutations are stored
  in the browser's `localStorage` and rely on idempotency support on the target
  endpoint. Replaying offline writes does not bypass server-side entitlement or
  validation.
- **Market data:** Yahoo Finance is unauthenticated and can rate-limit or fail;
  gold falls back to cost basis and stock prices remain at their last stored
  values. Dividend projections are estimates, not guarantees.
- **IDX conventions:** stock symbols are expected on IDX unless a dot suffix is
  supplied; stock quantity is stored in lots of 100 shares, while Yahoo prices
  are per share. Be careful when entering data outside IDX conventions.
- **Background jobs:** recurring application, price refresh, and monthly
  analysis are critical scheduled paths. Monitor cron responses and configure a
  real scheduler outside Vercel if the app is hosted elsewhere.
- **Related documents:** [README.md](README.md) covers setup and commands.
  [PRD.md](PRD.md) describes product scope, while
  [PRD-GrandWealth.md](PRD-GrandWealth.md) is the earlier superseded draft. If
  they disagree with this document, the implemented code and this reference
  are the intended source of truth.
