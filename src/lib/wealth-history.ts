/**
 * Historical net-worth computation.
 *
 * Reconstructs a month-by-month net-worth series from the user's raw records.
 *
 *   - wallets = all wallet balances at month end (balances are derived from
 *               opening balances, transactions, gold, stocks, stock sales,
 *               and transfers). `cash` is kept as a legacy alias for the same
 *               wallet total.
 *   - gold    = weight held at month end × current price/gram (or cost basis)
 *   - stocks  = remaining lots at month end × (current price or average cost)
 *   - savings = cumulative bank deposits - withdrawals
 *   - debt    = sum of remaining loan balances for loans started by month end
 *
 *   net worth = wallets + gold + stocks + savings - debt
 */

import { computeGoldPortfolio } from "./gold"
import { computeStockPortfolio, type StockBuyLike, type StockSaleLike } from "./stocks"
import { totalWalletBalance, type WalletBalanceInput } from "./wallets"
import {
  getBudgetMonthKey,
  getBudgetMonthLabel,
  getBudgetMonthRange,
  getPreviousBudgetMonthKey,
} from "./budget-months"

export type TransactionLike = {
  type: "INCOME" | "EXPENSE"
  amount: number
  date: Date
  walletId?: string
}

export type GoldDepositLike = {
  type: "BUY" | "SELL"
  weightGram: number
  totalAmount: number
  date: Date
  alreadyOwned?: boolean
  walletId?: string | null
}

export type BankSavingLike = {
  type: "DEPOSIT" | "WITHDRAWAL"
  amount: number
  date: Date
  alreadyOwned?: boolean
}

export type LoanLike = {
  startDate: Date
  remainingBalance: number
}

export interface WealthPoint {
  month: string // "YYYY-MM"
  label: string // "Jan 2026"
  /** Legacy alias for total wallet balances (kept for existing chart types). */
  cash: number
  wallets: number
  gold: number
  stocks: number
  savings: number
  debt: number
  assets: number
  total: number
}

export interface WealthHistoryInput extends WalletBalanceInput {
  transactions: TransactionLike[]
  goldDeposits: GoldDepositLike[]
  stocks: StockBuyLike[]
  stockSales?: StockSaleLike[]
  bankSavings: BankSavingLike[]
  loans: LoanLike[]
  /** Current live gold price in IDR/gram. Falls back to cost basis when null. */
  goldPricePerGram: number | null
  /** Number of months to include. Defaults to 12. */
  months?: number
  /** Reference "now" date for the series end. Defaults to the current date. */
  endDate?: Date
  /**
   * Day the budget month starts (1-28). Defaults to 1 (calendar months). When
   * set, each point's cutoff is the END of that budget month period, so the
   * series lines up with budgets, the dashboard, and the transactions page.
   */
  startDay?: number
}

export function computeNetWorthHistory(input: WealthHistoryInput): WealthPoint[] {
  const { months = 12, endDate = new Date(), startDay = 1 } = input
  const now = new Date(endDate)

  const keys: string[] = []
  let key = getBudgetMonthKey(now, startDay)
  for (let i = 0; i < months; i++) {
    keys.unshift(key)
    key = getPreviousBudgetMonthKey(key, startDay)
  }

  return keys.map((key) => {
    const period = getBudgetMonthRange(key, startDay)
    const cutoff = new Date(period.end)
    cutoff.setHours(23, 59, 59, 999)

    const wallets = totalWalletBalance(
      {
        wallets: input.wallets ?? [],
        transactions: input.transactions.map((tx) => ({ ...tx, walletId: tx.walletId ?? "" })),
        goldDeposits: input.goldDeposits,
        stocks: input.stocks,
        stockSales: input.stockSales ?? [],
        transfers: input.transfers ?? [],
      },
      cutoff,
    )

    const depositsUpTo = input.goldDeposits.filter((g) => g.date <= cutoff)
    const { totalWeight: goldWeight, totalInvested: goldCost } = computeGoldPortfolio(depositsUpTo)

    const portfolio = computeStockPortfolio(input.stocks, input.stockSales ?? [], cutoff)
    const stocksValue = portfolio.totalMarketValue

    let savings = 0
    for (const b of input.bankSavings) {
      if (b.date > cutoff) continue
      savings += b.type === "DEPOSIT" ? b.amount : -b.amount
    }

    let debt = 0
    for (const l of input.loans) {
      if (l.startDate <= cutoff) debt += l.remainingBalance
    }

    const goldValue =
      input.goldPricePerGram != null ? goldWeight * input.goldPricePerGram : goldCost

    const assets = wallets + goldValue + stocksValue + savings
    const total = assets - debt

    return {
      month: key,
      label: getBudgetMonthLabel(key, startDay),
      cash: wallets,
      wallets,
      gold: goldValue,
      stocks: stocksValue,
      savings,
      debt,
      assets,
      total,
    }
  })
}
