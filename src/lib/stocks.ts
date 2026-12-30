export const SHARES_PER_LOT = 100

export type StockBuyLike = {
  symbol: string
  name: string
  quantity: number
  buyPrice: number
  currentPrice: number | null
  date: Date
  alreadyOwned?: boolean
  walletId?: string | null
  id?: string
  notes?: string | null
}

export type StockSaleLike = {
  id?: string
  symbol: string
  name?: string
  lots: number
  pricePerLot: number
  date: Date
  walletId?: string | null
  notes?: string | null
}

export interface StockHolding {
  symbol: string
  name: string
  boughtLots: number
  soldLots: number
  heldLots: number
  averageCostPerLot: number
  costBasis: number
  marketValue: number
  currentPricePerShare: number | null
  realizedGain: number
}

export interface StockPortfolio {
  holdings: StockHolding[]
  totalHeldLots: number
  totalCostBasis: number
  totalMarketValue: number
  totalRealizedGain: number
}

function inRange(date: Date, cutoff?: Date): boolean {
  return cutoff == null || date <= cutoff
}

function normalizeSymbol(symbol: string): string {
  return symbol.toUpperCase().replace(/\.JK$/, "")
}

/**
 * Average-cost stock portfolio across all buy records (Stock) and sell records
 * (StockSale) for a user. Buys and sells date-filter when a cutoff is given.
 *
 * Average cost per lot = total buy cost / total bought lots for the symbol.
 * A sale does not change average cost. Held lots = bought lots - sold lots.
 */
export function computeStockPortfolio(
  buys: StockBuyLike[],
  sales: StockSaleLike[] = [],
  cutoff?: Date,
): StockPortfolio {
  const groups = new Map<
    string,
    {
      name: string
      boughtLots: number
      buyCost: number
      soldLots: number
      realizedGain: number
      currentPrice: number | null
      latestPriceDate: number
    }
  >()

  for (const buy of buys) {
    if (!inRange(buy.date, cutoff)) continue
    const symbol = normalizeSymbol(buy.symbol)
    const g =
      groups.get(symbol) ??
      {
        name: buy.name,
        boughtLots: 0,
        buyCost: 0,
        soldLots: 0,
        realizedGain: 0,
        currentPrice: null,
        latestPriceDate: -Infinity,
      }
    g.name = buy.name || g.name
    g.boughtLots += buy.quantity
    g.buyCost += buy.quantity * buy.buyPrice
    if (buy.currentPrice != null && buy.date.getTime() >= g.latestPriceDate) {
      g.currentPrice = buy.currentPrice
      g.latestPriceDate = buy.date.getTime()
    }
    groups.set(symbol, g)
  }

  // Realized gain uses average cost across all buys for the symbol.
  const averageCostBySymbol = new Map<string, number>()
  for (const [symbol, g] of groups) {
    averageCostBySymbol.set(symbol, g.boughtLots > 0 ? g.buyCost / g.boughtLots : 0)
  }

  for (const sale of sales) {
    if (!inRange(sale.date, cutoff)) continue
    const symbol = normalizeSymbol(sale.symbol)
    const g =
      groups.get(symbol) ??
      {
        name: sale.name ?? symbol,
        boughtLots: 0,
        buyCost: 0,
        soldLots: 0,
        realizedGain: 0,
        currentPrice: null,
        latestPriceDate: -Infinity,
      }
    g.soldLots += sale.lots
    const avg = averageCostBySymbol.get(symbol) ?? 0
    g.realizedGain += sale.lots * sale.pricePerLot - sale.lots * avg
    if (!g.name || g.name === symbol) g.name = sale.name ?? g.name
    groups.set(symbol, g)
  }

  const holdings: StockHolding[] = []
  let totalHeldLots = 0
  let totalCostBasis = 0
  let totalMarketValue = 0
  let totalRealizedGain = 0

  for (const [symbol, g] of groups) {
    const averageCostPerLot = g.boughtLots > 0 ? g.buyCost / g.boughtLots : 0
    const heldLots = Math.max(0, g.boughtLots - g.soldLots)
    const costBasis = heldLots * averageCostPerLot
    const pricePerLot =
      g.currentPrice != null ? g.currentPrice * SHARES_PER_LOT : averageCostPerLot
    const marketValue = heldLots * pricePerLot

    holdings.push({
      symbol,
      name: g.name,
      boughtLots: g.boughtLots,
      soldLots: g.soldLots,
      heldLots,
      averageCostPerLot,
      costBasis,
      marketValue,
      currentPricePerShare: g.currentPrice,
      realizedGain: g.realizedGain,
    })

    totalHeldLots += heldLots
    totalCostBasis += costBasis
    totalMarketValue += marketValue
    totalRealizedGain += g.realizedGain
  }

  holdings.sort((a, b) => a.symbol.localeCompare(b.symbol))

  return { holdings, totalHeldLots, totalCostBasis, totalMarketValue, totalRealizedGain }
}

export function findOversoldSymbol(
  buys: StockBuyLike[],
  sales: StockSaleLike[],
): { symbol: string; boughtLots: number; soldLots: number } | null {
  const bought = new Map<string, number>()
  const sold = new Map<string, number>()
  for (const b of buys) {
    const symbol = normalizeSymbol(b.symbol)
    bought.set(symbol, (bought.get(symbol) ?? 0) + b.quantity)
  }
  for (const s of sales) {
    const symbol = normalizeSymbol(s.symbol)
    sold.set(symbol, (sold.get(symbol) ?? 0) + s.lots)
  }
  for (const symbol of new Set([...bought.keys(), ...sold.keys()])) {
    const boughtLots = bought.get(symbol) ?? 0
    const soldLots = sold.get(symbol) ?? 0
    if (soldLots > boughtLots) return { symbol, boughtLots, soldLots }
  }
  return null
}

export function heldLotsForSymbol(
  buys: StockBuyLike[],
  sales: StockSaleLike[],
  symbol: string,
  cutoff?: Date,
): { heldLots: number; boughtLots: number; soldLots: number; averageCostPerLot: number } {
  const normalized = normalizeSymbol(symbol)
  const matchingBuys = buys.filter(
    (b) => normalizeSymbol(b.symbol) === normalized && inRange(b.date, cutoff),
  )
  const matchingSales = sales.filter(
    (s) => normalizeSymbol(s.symbol) === normalized && inRange(s.date, cutoff),
  )
  const boughtLots = matchingBuys.reduce((sum, b) => sum + b.quantity, 0)
  const buyCost = matchingBuys.reduce((sum, b) => sum + b.quantity * b.buyPrice, 0)
  const soldLots = matchingSales.reduce((sum, s) => sum + s.lots, 0)
  return {
    boughtLots,
    soldLots,
    heldLots: boughtLots - soldLots,
    averageCostPerLot: boughtLots > 0 ? buyCost / boughtLots : 0,
  }
}
