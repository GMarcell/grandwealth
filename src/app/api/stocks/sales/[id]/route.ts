import { NextResponse } from "next/server"
import { withProUser } from "@/lib/api-handler"
import { prisma } from "@/lib/prisma"
import { updateStockSaleSchema, safeParseBody } from "@/lib/validation"
import { shortCircuitIdempotent, recordIdempotencyKey } from "@/lib/idempotency"
import { findOversoldSymbol } from "@/lib/stocks"
import { checkWalletForWrite } from "@/lib/wallet-access"
import { SALE_CATEGORY, stockSaleTransactionDescription } from "@/lib/asset-transactions"

async function getOwnedSale(id: string, userId: string) {
  const sale = await prisma.stockSale.findUnique({
    where: { id },
    include: { transaction: true },
  })
  if (!sale || sale.userId !== userId) return null
  return sale
}

export const PATCH = withProUser(PATCH_handler)

async function PATCH_handler(
  userId: string,
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params

  try {
    const replayed = await shortCircuitIdempotent(req, userId)
    if (replayed) return replayed

    const existing = await getOwnedSale(id, userId)
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 })
    }

    const parsed = await safeParseBody(req, updateStockSaleSchema)
    if ("error" in parsed) return parsed.error

    const { symbol, lots, pricePerLot, walletId, date, notes } = parsed.data

    if (walletId !== undefined) {
      const walletCheck = await checkWalletForWrite(userId, walletId, {
        allowArchivedId: existing.walletId,
      })
      if (!walletCheck.ok) {
        return NextResponse.json({ error: walletCheck.error }, { status: walletCheck.status })
      }
    }

    const [buys, sales] = await Promise.all([
      prisma.stock.findMany({ where: { userId }, orderBy: { date: "asc" } }),
      prisma.stockSale.findMany({ where: { userId }, orderBy: { date: "asc" } }),
    ])
    const proposedSales = sales.map((s) =>
      s.id === id
        ? {
            ...s,
            symbol: symbol ?? s.symbol,
            lots: lots ?? s.lots,
          }
        : s,
    )
    const oversold = findOversoldSymbol(buys, proposedSales)
    if (oversold) {
      return NextResponse.json(
        {
          error: `Cannot sell ${oversold.soldLots} lots of ${oversold.symbol}: only ${oversold.boughtLots} bought`,
        },
        { status: 400 },
      )
    }

    const data: Record<string, unknown> = {}
    if (symbol !== undefined) data.symbol = symbol
    if (lots !== undefined) data.lots = lots
    if (pricePerLot !== undefined) data.pricePerLot = pricePerLot
    if (walletId !== undefined) data.walletId = walletId
    if (date !== undefined) data.date = new Date(date)
    if (notes !== undefined) data.notes = notes ?? null

    const nextSymbol = symbol ?? existing.symbol
    const nextLots = lots ?? existing.lots
    const nextPrice = pricePerLot ?? existing.pricePerLot
    const nextDate = (data.date as Date | undefined) ?? existing.date
    const nextNotes = notes !== undefined ? (notes ?? null) : existing.notes
    const nextWalletId = walletId ?? existing.walletId
    const existingTransaction = (
      existing as typeof existing & { transaction?: { id: string } | null }
    ).transaction

    const updated = await prisma.$transaction(async (tx) => {
      const result = await tx.stockSale.update({ where: { id }, data })

      if (existingTransaction) {
        await tx.transaction.update({
          where: { id: existingTransaction.id },
          data: {
            type: "INCOME",
            category: SALE_CATEGORY,
            amount: nextLots * nextPrice,
            description: stockSaleTransactionDescription(nextSymbol, nextLots, nextNotes),
            date: nextDate,
            walletId: nextWalletId,
          },
        })
      } else if (existing.syncTransaction) {
        await tx.transaction.create({
          data: {
            type: "INCOME",
            category: SALE_CATEGORY,
            amount: nextLots * nextPrice,
            description: stockSaleTransactionDescription(nextSymbol, nextLots, nextNotes),
            date: nextDate,
            userId,
            walletId: nextWalletId,
            stockSaleId: id,
          },
        })
      }

      return result
    })

    await recordIdempotencyKey(req, userId)

    return NextResponse.json({
      id: updated.id,
      symbol: updated.symbol,
      name: updated.name,
      lots: updated.lots,
      pricePerLot: updated.pricePerLot,
      proceeds: updated.lots * updated.pricePerLot,
      date: updated.date.toISOString(),
      notes: updated.notes,
      walletId: updated.walletId,
    })
  } catch (error) {
    console.error("Update stock sale error:", error)
    return NextResponse.json({ error: "Failed to update stock sale" }, { status: 500 })
  }
}

export const DELETE = withProUser(DELETE_handler)

async function DELETE_handler(
  userId: string,
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params

  try {
    const replayed = await shortCircuitIdempotent(req, userId)
    if (replayed) return replayed

    const existing = await getOwnedSale(id, userId)
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 })
    }

    await prisma.stockSale.delete({ where: { id } })
    await recordIdempotencyKey(req, userId)
    return NextResponse.json({ success: true })
  } catch (error) {
    console.error("Delete stock sale error:", error)
    return NextResponse.json({ error: "Failed to delete stock sale" }, { status: 500 })
  }
}
