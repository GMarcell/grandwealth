export type WalletType = "CASH" | "BANK" | "EWALLET"

export type WalletLike = {
  id: string
  type: WalletType
  openingBalance: number
  archived?: boolean
}

export type WalletTransactionLike = {
  type: "INCOME" | "EXPENSE"
  amount: number
  walletId?: string | null
  date?: Date
}

export type WalletGoldLike = {
  type: "BUY" | "SELL"
  totalAmount: number
  walletId?: string | null
  alreadyOwned?: boolean
  date?: Date
}

export type WalletStockLike = {
  quantity: number
  buyPrice: number
  walletId?: string | null
  alreadyOwned?: boolean
  date?: Date
}

export type WalletStockSaleLike = {
  lots: number
  pricePerLot: number
  walletId?: string | null
  date?: Date
}

export type WalletTransferLike = {
  fromWalletId: string
  toWalletId: string
  amount: number
  fee?: number
  date?: Date
}

export type WalletEntryLike = {
  amount: number
  walletId?: string | null
  date?: Date
}

export interface WalletBalanceInput {
  wallets?: WalletLike[]
  transactions?: WalletTransactionLike[]
  goldDeposits?: WalletGoldLike[]
  stocks?: WalletStockLike[]
  stockSales?: WalletStockSaleLike[]
  transfers?: WalletTransferLike[]
  walletEntries?: WalletEntryLike[]
}

function beforeCutoff(date: Date | undefined, cutoff: Date | undefined): boolean {
  if (!cutoff) return true
  return date == null || date <= cutoff
}

/**
 * Calculate every wallet's balance from records. Balances are never stored, so
 * editing or deleting a record updates the balance automatically.
 *
 * Transfer records move only `amount`. The transfer fee is a linked expense
 * transaction in the source wallet, so it is subtracted once as an expense.
 */
export function computeWalletBalances(
  input: WalletBalanceInput,
  cutoff?: Date,
): Map<string, number> {
  const balances = new Map<string, number>()

  for (const wallet of input.wallets ?? []) {
    balances.set(wallet.id, wallet.openingBalance)
  }

  const add = (walletId: string | null | undefined, amount: number) => {
    if (!walletId || !balances.has(walletId)) return
    balances.set(walletId, (balances.get(walletId) ?? 0) + amount)
  }

  for (const tx of input.transactions ?? []) {
    if (!beforeCutoff(tx.date, cutoff)) continue
    add(tx.walletId, tx.type === "INCOME" ? tx.amount : -tx.amount)
  }

  for (const gold of input.goldDeposits ?? []) {
    if (gold.alreadyOwned) continue
    if (!beforeCutoff(gold.date, cutoff)) continue
    add(gold.walletId, gold.type === "BUY" ? -gold.totalAmount : gold.totalAmount)
  }

  for (const stock of input.stocks ?? []) {
    if (stock.alreadyOwned) continue
    if (!beforeCutoff(stock.date, cutoff)) continue
    add(stock.walletId, -(stock.quantity * stock.buyPrice))
  }

  for (const sale of input.stockSales ?? []) {
    if (!beforeCutoff(sale.date, cutoff)) continue
    add(sale.walletId, sale.lots * sale.pricePerLot)
  }

  for (const transfer of input.transfers ?? []) {
    if (!beforeCutoff(transfer.date, cutoff)) continue
    add(transfer.fromWalletId, -transfer.amount)
    add(transfer.toWalletId, transfer.amount)
  }

  for (const entry of input.walletEntries ?? []) {
    if (!beforeCutoff(entry.date, cutoff)) continue
    add(entry.walletId, entry.amount)
  }

  return balances
}

/** Sum of all wallet balances. */
export function totalWalletBalance(input: WalletBalanceInput, cutoff?: Date): number {
  let total = 0
  for (const value of computeWalletBalances(input, cutoff).values()) {
    total += value
  }
  return total
}

/** Cash on Hand is physical cash wallets only. */
export function computeCashOnHand(input: WalletBalanceInput, cutoff?: Date): number {
  const balances = computeWalletBalances(input, cutoff)
  let total = 0
  for (const wallet of input.wallets ?? []) {
    if (wallet.type === "CASH") total += balances.get(wallet.id) ?? 0
  }
  return total
}

/** Total wallet balances excluding archived wallets. Archived wallets must be zero anyway. */
export function totalActiveWalletBalance(input: WalletBalanceInput, cutoff?: Date): number {
  const active = (input.wallets ?? []).filter((w) => !w.archived)
  return totalWalletBalance({ ...input, wallets: active }, cutoff)
}
