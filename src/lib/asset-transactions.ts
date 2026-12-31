/**
 * Money transactions linked to gold and stock records.
 *
 * New buys create one EXPENSE. New sells create one INCOME. Existing records
 * are not backfilled: their syncTransaction flag stays false, so their money
 * lives only in the transactions the user already has.
 */

export const GOLD_CATEGORY = "GOLD"
export const STOCK_CATEGORY = "STOCKS"
export const SALE_CATEGORY = "INVESTMENT"

export type GoldAdjustment = "WEIGHT" | "PRICE_PER_GRAM"

function formatNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Math.round(value * 100) / 100)
}

export function goldTransactionType(type: "BUY" | "SELL"): "INCOME" | "EXPENSE" {
  return type === "BUY" ? "EXPENSE" : "INCOME"
}

export function goldTransactionCategory(type: "BUY" | "SELL"): string {
  return type === "BUY" ? GOLD_CATEGORY : SALE_CATEGORY
}

export function goldTransactionDescription(
  type: "BUY" | "SELL",
  weightGram: number,
  notes?: string | null,
): string {
  const base = `${type === "BUY" ? "Buy" : "Sell"} ${formatNumber(weightGram)} g gold`
  return notes ? `${base} — ${notes}` : base
}

export function stockTransactionDescription(
  symbol: string,
  quantity: number,
  notes?: string | null,
): string {
  const base = `Buy ${quantity} ${quantity === 1 ? "lot" : "lots"} ${symbol}`
  return notes ? `${base} — ${notes}` : base
}

export function stockSaleTransactionDescription(
  symbol: string,
  lots: number,
  notes?: string | null,
): string {
  const base = `Sell ${lots} ${lots === 1 ? "lot" : "lots"} ${symbol}`
  return notes ? `${base} — ${notes}` : base
}

/**
 * Price per lot that stores an amount exactly. Currency is kept to 2 decimals,
 * so an amount that does not divide into whole cents is rejected.
 */
export function pricePerLotForAmount(amount: number, lots: number): number | null {
  if (!Number.isFinite(amount) || amount <= 0 || !Number.isInteger(lots) || lots <= 0) {
    return null
  }
  const price = Math.round((amount / lots) * 100) / 100
  if (price <= 0) return null
  if (Math.abs(price * lots - amount) > 1e-6) return null
  return price
}

/**
 * Apply an amount edit to a gold record. The caller must choose whether the
 * weight or the price per gram changes. Returns null when the result is not
 * positive.
 */
export function applyGoldAmountChange(
  gold: { weightGram: number; pricePerGram: number },
  amount: number,
  adjustment: GoldAdjustment,
): { weightGram: number; pricePerGram: number; totalAmount: number } | null {
  if (!Number.isFinite(amount) || amount <= 0) return null
  const weightGram = adjustment === "WEIGHT" ? amount / gold.pricePerGram : gold.weightGram
  const pricePerGram = adjustment === "PRICE_PER_GRAM" ? amount / gold.weightGram : gold.pricePerGram
  if (!Number.isFinite(weightGram) || weightGram <= 0) return null
  if (!Number.isFinite(pricePerGram) || pricePerGram <= 0) return null
  return { weightGram, pricePerGram, totalAmount: amount }
}

export type LinkedAssetKind = "GOLD" | "STOCK" | "STOCK_SALE"

export function linkedAssetKind(tx: {
  goldDepositId?: string | null
  stockId?: string | null
  stockSaleId?: string | null
}): LinkedAssetKind | null {
  if (tx.goldDepositId) return "GOLD"
  if (tx.stockId) return "STOCK"
  if (tx.stockSaleId) return "STOCK_SALE"
  return null
}

export function assetLabel(kind: LinkedAssetKind): string {
  if (kind === "GOLD") return "gold record"
  if (kind === "STOCK") return "stock record"
  return "stock sale"
}
