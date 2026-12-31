import { NextResponse } from "next/server"
import { withProUser } from "@/lib/api-handler"
import { prisma } from "@/lib/prisma"
import { createStockSaleSchema, safeParseBody } from "@/lib/validation"
import { rateLimit } from "@/lib/rate-limit"
import { shortCircuitIdempotent, recordIdempotencyKey } from "@/lib/idempotency"
import { heldLotsForSymbol } from "@/lib/stocks"
import { checkWalletForWrite } from "@/lib/wallet-access"
import { SALE_CATEGORY, stockSaleTransactionDescription } from "@/lib/asset-transactions"

export const GET = withProUser(GET_handler)

async function GET_handler(userId: string) {
  try {
    const sales = await prisma.stockSale.findMany({
      where: { userId },
      orderBy: { date: "desc" },
      take: 100,
      include: {
        wallet: { select: { name: true } },
        transaction: { select: { id: true } },
      },
    })

    return NextResponse.json({
      data: sales.map((s) => ({
        id: s.id,
        symbol: s.symbol,
        name: s.name,
        lots: s.lots,
        pricePerLot: s.pricePerLot,
        proceeds: s.lots * s.pricePerLot,
        date: s.date.toISOString(),
        notes: s.notes,
        walletId: s.walletId,
        walletName: (s as { wallet?: { name: string } | null }).wallet?.name ?? null,
        linkedTransactionId:
          (s as { transaction?: { id: string } | null }).transaction?.id ?? null,
      })),
    })
  } catch (error) {
    console.error("List stock sales error:", error)
    return NextResponse.json({ error: "Failed to load stock sales" }, { status: 500 })
  }
}

export const POST = withProUser(POST_handler)

async function POST_handler(userId: string, req: Request) {
  const limiter = await rateLimit(`stock-sales:${userId}`, { limit: 30, windowMs: 60_000 })
  if (!limiter.allowed) {
    return NextResponse.json({ error: "Too many requests. Please slow down." }, { status: 429 })
  }

  try {
    const replayed = await shortCircuitIdempotent(req, userId)
    if (replayed) return replayed

    const parsed = await safeParseBody(req, createStockSaleSchema)
    if ("error" in parsed) return parsed.error

    const { symbol, lots, pricePerLot, walletId, date, notes } = parsed.data

    const walletCheck = await checkWalletForWrite(userId, walletId)
    if (!walletCheck.ok) {
      return NextResponse.json({ error: walletCheck.error }, { status: walletCheck.status })
    }

    const [buys, sales] = await Promise.all([
      prisma.stock.findMany({ where: { userId }, orderBy: { date: "asc" } }),
      prisma.stockSale.findMany({ where: { userId }, orderBy: { date: "asc" } }),
    ])
    const holding = heldLotsForSymbol(buys, sales, symbol)
    if (lots > holding.heldLots) {
      return NextResponse.json(
        {
          error: `Cannot sell ${lots} lots of ${symbol}: only ${holding.heldLots} lots held`,
        },
        { status: 400 },
      )
    }

    const matchingBuy = buys.find(
      (b) => b.symbol.toUpperCase().replace(/\.JK$/, "") === symbol,
    )
    const name = matchingBuy?.name ?? symbol

    const sale = await prisma.$transaction(async (tx) => {
      const created = await tx.stockSale.create({
        data: {
          symbol,
          name,
          lots,
          pricePerLot,
          date: date ? new Date(date) : new Date(),
          notes: notes ?? null,
          walletId,
          userId,
          syncTransaction: true,
        },
      })

      await tx.transaction.create({
        data: {
          type: "INCOME",
          category: SALE_CATEGORY,
          amount: created.lots * created.pricePerLot,
          description: stockSaleTransactionDescription(
            created.symbol,
            created.lots,
            created.notes,
          ),
          date: created.date,
          userId,
          walletId: created.walletId,
          stockSaleId: created.id,
        },
      })

      return created
    })

    await recordIdempotencyKey(req, userId)

    return NextResponse.json(
      {
        id: sale.id,
        symbol: sale.symbol,
        name: sale.name,
        lots: sale.lots,
        pricePerLot: sale.pricePerLot,
        proceeds: sale.lots * sale.pricePerLot,
        date: sale.date.toISOString(),
        notes: sale.notes,
        walletId: sale.walletId,
        linkedTransactionId: null,
      },
      { status: 201 },
    )
  } catch (error) {
    console.error("Create stock sale error:", error)
    return NextResponse.json({ error: "Failed to sell stock" }, { status: 500 })
  }
}
