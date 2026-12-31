import { NextResponse } from "next/server"
import { withProUser } from "@/lib/api-handler"
import { prisma } from "@/lib/prisma"
import { createStockSchema, safeParseBody } from "@/lib/validation"
import { rateLimit, getRateLimitKey } from "@/lib/rate-limit"
import { fetchStockPrice } from "@/lib/prices"
import { shortCircuitIdempotent, recordIdempotencyKey } from "@/lib/idempotency"
import { parsePagination, paginatedResponse } from "@/lib/utils"
import { computeStockPortfolio } from "@/lib/stocks"
import { checkWalletForWrite } from "@/lib/wallet-access"
import { STOCK_CATEGORY, stockTransactionDescription } from "@/lib/asset-transactions"
import type { Prisma } from "@prisma/client"

export const GET = withProUser(GET_handler)

async function GET_handler(userId: string, req: Request) {
  const limiter = await rateLimit(`stocks-get:${getRateLimitKey(req, userId)}`, {
    limit: 60,
    windowMs: 60_000,
  })
  if (!limiter.allowed) {
    return NextResponse.json({ error: "Too many requests. Please slow down." }, { status: 429 })
  }

  const url = new URL(req.url)
  const searchQuery = url.searchParams.get("search")?.trim()

  const where: Prisma.StockWhereInput = {
    userId: userId,
    ...(searchQuery
      ? {
          OR: [
            { symbol: { contains: searchQuery, mode: "insensitive" } },
            { name: { contains: searchQuery, mode: "insensitive" } },
          ],
        }
      : {}),
  }

  const pagination = parsePagination(req.url, 25)

  if (!pagination) {
    // Legacy: return plain array when no pagination params
    const stocks = await prisma.stock.findMany({
      where,
      orderBy: { date: "desc" },
      include: {
        wallet: { select: { name: true } },
        transaction: { select: { id: true } },
      },
    })
    return NextResponse.json(
      stocks.map((s) => ({
        id: s.id,
        symbol: s.symbol,
        name: s.name,
        quantity: s.quantity,
        buyPrice: s.buyPrice,
        currentPrice: s.currentPrice,
        lastPriceUpdated: s.lastPriceUpdated?.toISOString() ?? null,
        date: s.date.toISOString(),
        alreadyOwned: s.alreadyOwned,
        walletId: s.walletId,
        walletName: (s as { wallet?: { name: string } | null }).wallet?.name ?? null,
        notes: s.notes,
        linkedTransactionId:
          (s as { transaction?: { id: string } | null }).transaction?.id ?? null,
      })),
    )
  }

  const [stocks, total, allBuys, allSales] = await Promise.all([
    prisma.stock.findMany({
      where,
      orderBy: { date: "desc" },
      skip: (pagination.page - 1) * pagination.pageSize,
      take: pagination.pageSize,
      include: {
        wallet: { select: { name: true } },
        transaction: { select: { id: true } },
      },
    }),
    prisma.stock.count({ where }),
    prisma.stock.findMany({ where: { userId }, orderBy: { date: "asc" } }),
    prisma.stockSale.findMany({ where: { userId }, orderBy: { date: "asc" } }),
  ])

  const mapped = stocks.map((s) => ({
    id: s.id,
    symbol: s.symbol,
    name: s.name,
    quantity: s.quantity,
    buyPrice: s.buyPrice,
    currentPrice: s.currentPrice,
    lastPriceUpdated: s.lastPriceUpdated?.toISOString() ?? null,
    date: s.date.toISOString(),
    alreadyOwned: s.alreadyOwned,
    walletId: s.walletId,
    walletName: (s as { wallet?: { name: string } | null }).wallet?.name ?? null,
    notes: s.notes,
    linkedTransactionId: (s as { transaction?: { id: string } | null }).transaction?.id ?? null,
  }))

  const portfolio = computeStockPortfolio(allBuys, allSales)

  return NextResponse.json({
    ...paginatedResponse(mapped, total, pagination),
    holdings: portfolio.holdings,
    summary: {
      totalHeldLots: portfolio.totalHeldLots,
      totalCostBasis: portfolio.totalCostBasis,
      totalMarketValue: portfolio.totalMarketValue,
      totalRealizedGain: portfolio.totalRealizedGain,
    },
  })
}

export const POST = withProUser(POST_handler)

async function POST_handler(userId: string, req: Request) {
  const limiter = await rateLimit(`stocks:${userId}`, {
    limit: 20,
    windowMs: 60_000,
  })
  if (!limiter.allowed) {
    return NextResponse.json({ error: "Too many requests. Please slow down." }, { status: 429 })
  }

  try {
    // Replayed offline write: the original already applied, so skip the create.
    const replayed = await shortCircuitIdempotent(req, userId)
    if (replayed) return replayed

    const parsed = await safeParseBody(req, createStockSchema)
    if ("error" in parsed) return parsed.error

    const { name, quantity, buyPrice, date, alreadyOwned, walletId, notes } = parsed.data
    // Normalize symbol: strip .JK suffix if present (e.g., "ANTM.JK" → "ANTM")
    const symbol = parsed.data.symbol.toUpperCase().replace(/\.JK$/, "")

    let resolvedWalletId: string | null = null
    if (!(alreadyOwned ?? false)) {
      if (!walletId) {
        return NextResponse.json({ error: "Wallet is required" }, { status: 400 })
      }
      const walletCheck = await checkWalletForWrite(userId, walletId)
      if (!walletCheck.ok) {
        return NextResponse.json({ error: walletCheck.error }, { status: walletCheck.status })
      }
      resolvedWalletId = walletId
    }

    // Create the stock record and its linked expense in one database transaction.
    const stock = await prisma.$transaction(async (tx) => {
      const created = await tx.stock.create({
        data: {
          symbol,
          name,
          quantity,
          buyPrice,
          date: date ? new Date(date) : new Date(),
          alreadyOwned: alreadyOwned ?? false,
          walletId: resolvedWalletId,
          notes: notes ?? null,
          userId: userId,
          syncTransaction: true,
        },
      })

      if (!created.alreadyOwned && created.walletId) {
        await tx.transaction.create({
          data: {
            type: "EXPENSE",
            category: STOCK_CATEGORY,
            amount: created.quantity * created.buyPrice,
            description: stockTransactionDescription(
              created.symbol,
              created.quantity,
              created.notes,
            ),
            date: created.date,
            userId,
            walletId: created.walletId,
            stockId: created.id,
          },
        })
      }

      return created
    })

    // Auto-fetch live price from Yahoo Finance
    let currentPrice = stock.currentPrice
    let lastPriceUpdated = stock.lastPriceUpdated
    try {
      const priceResult = await fetchStockPrice(symbol)
      if (priceResult?.price != null) {
        currentPrice = priceResult.price
        lastPriceUpdated = new Date()
        // Update the stock with the live price
        await prisma.stock.update({
          where: { id: stock.id },
          data: {
            currentPrice: currentPrice,
            lastPriceUpdated: lastPriceUpdated,
          },
        })
      }
    } catch {
      // Non-blocking — auto-fetch failed, stock still created without live price
      console.warn(`Could not auto-fetch price for ${symbol}`)
    }

    await recordIdempotencyKey(req, userId)

    return NextResponse.json(
      {
        id: stock.id,
        symbol: stock.symbol,
        name: stock.name,
        quantity: stock.quantity,
        buyPrice: stock.buyPrice,
        currentPrice,
        lastPriceUpdated: lastPriceUpdated?.toISOString() ?? null,
        date: stock.date.toISOString(),
        alreadyOwned: stock.alreadyOwned,
        walletId: stock.walletId,
        notes: stock.notes,
        linkedTransactionId: null,
      },
      { status: 201 },
    )
  } catch (error) {
    console.error("Create stock error:", error)
    return NextResponse.json({ error: "Failed to create stock" }, { status: 500 })
  }
}
