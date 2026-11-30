/**
 * Internal money movements: cash ↔ tracked assets.
 *
 * Depositing into savings, buying gold, or buying stocks moves money OUT of
 * cash; withdrawing from savings or selling gold moves it back IN. These are
 * transfers, not income or expenses — they must never change the income and
 * expense totals, budgets, or the savings rate. A transfer leaves net wealth
 * unchanged: cash falls by the amount the asset rises (and vice versa).
 *
 * "Cash" is therefore all-time net cash flow (income − expenses) minus the net
 * amount moved into tracked assets.
 */

export type SavingsTransferLike = {
  type: "DEPOSIT" | "WITHDRAWAL"
  amount: number
  date: Date
  /** Balance that existed before tracking began — not a cash transfer. */
  alreadyOwned?: boolean
}

export type GoldTransferLike = {
  type: "BUY" | "SELL"
  totalAmount: number
  date: Date
  /** Held before tracking began — not a cash transfer. */
  alreadyOwned?: boolean
}

export type StockTransferLike = {
  quantity: number
  /** Cost per lot at purchase time (not the current market price). */
  buyPrice: number
  date: Date
  /** Held before tracking began — not a cash transfer. */
  alreadyOwned?: boolean
}

export interface CashTransferInput {
  bankSavings?: SavingsTransferLike[]
  goldDeposits?: GoldTransferLike[]
  stocks?: StockTransferLike[]
}

/**
 * Net cash moved INTO tracked assets. Positive means cash was spent on assets
 * (so cash on hand is lower); negative means assets returned cash.
 *
 * When `cutoff` is given, only transfers dated on or before it are counted,
 * which is what the month-by-month net-worth series needs.
 */
export function computeNetCashTransfers(input: CashTransferInput, cutoff?: Date): number {
  let net = 0

  for (const saving of input.bankSavings ?? []) {
    if (saving.alreadyOwned) continue
    if (cutoff && saving.date > cutoff) continue
    net += saving.type === "DEPOSIT" ? saving.amount : -saving.amount
  }

  for (const gold of input.goldDeposits ?? []) {
    if (gold.alreadyOwned) continue
    if (cutoff && gold.date > cutoff) continue
    net += gold.type === "BUY" ? gold.totalAmount : -gold.totalAmount
  }

  // Stocks have no sell record yet: every position is a cash purchase at cost.
  for (const stock of input.stocks ?? []) {
    if (stock.alreadyOwned) continue
    if (cutoff && stock.date > cutoff) continue
    net += stock.quantity * stock.buyPrice
  }

  return net
}

/** Cash on hand: net cash flow minus what was moved into savings, gold, stocks. */
export function computeCashBalance(
  netCashflow: number,
  input: CashTransferInput,
  cutoff?: Date,
): number {
  return netCashflow - computeNetCashTransfers(input, cutoff)
}
