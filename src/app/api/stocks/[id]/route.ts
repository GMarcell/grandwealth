import { NextResponse } from "next/server"
import { withProUser } from "@/lib/api-handler"
import { prisma } from "@/lib/prisma"
import { updateStockSchema, safeParseBody } from "@/lib/validation"
import { shortCircuitIdempotent, recordIdempotencyKey } from "@/lib/idempotency"
import { findOversoldSymbol } from "@/lib/stocks"
import { checkWalletForWrite } from "@/lib/wallet-access"
import { STOCK_CATEGORY, stockTransactionDescription } from "@/lib/asset-transactions"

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

    const existing = await prisma.stock.findUnique({
      where: { id },
      include: { transaction: true },
    })
    if (!existing || existing.userId !== userId) {
      return NextResponse.json({ error: "Not found" }, { status: 404 })
    }

    const parsed = await safeParseBody(req, updateStockSchema)
    if ("error" in parsed) return parsed.error

    const { symbol, name, quantity, buyPrice, date, alreadyOwned, walletId, notes } = parsed.data
    const data: Record<string, unknown> = {}
    if (symbol !== undefined) data.symbol = symbol.toUpperCase().replace(/\.JK$/, "")
    if (name !== undefined) data.name = name
    if (quantity !== undefined) data.quantity = quantity
    if (buyPrice !== undefined) data.buyPrice = buyPrice
    if (date !== undefined) data.date = new Date(date)
    if (alreadyOwned !== undefined) data.alreadyOwned = alreadyOwned
    if (notes !== undefined) data.notes = notes

    const nextAlreadyOwned = alreadyOwned ?? existing.alreadyOwned
    if (nextAlreadyOwned) {
      data.walletId = null
    } else if (walletId !== undefined) {
      if (!walletId) {
        return NextResponse.json({ error: "Wallet is required" }, { status: 400 })
      }
      const walletCheck = await checkWalletForWrite(userId, walletId, {
        allowArchivedId: existing.walletId,
      })
      if (!walletCheck.ok) {
        return NextResponse.json({ error: walletCheck.error }, { status: walletCheck.status })
      }
      data.walletId = walletId
    } else if (!existing.walletId) {
      return NextResponse.json({ error: "Wallet is required" }, { status: 400 })
    }

    // Edits must not leave past sales with more sold lots than bought lots.
    const [allBuys, allSales] = await Promise.all([
      prisma.stock.findMany({ where: { userId }, orderBy: { date: "asc" } }),
      prisma.stockSale.findMany({ where: { userId }, orderBy: { date: "asc" } }),
    ])
    const proposedBuys = allBuys.map((buy) =>
      buy.id === id
        ? {
            ...buy,
            symbol:
              (data.symbol as string | undefined) ??
              buy.symbol,
            name: (data.name as string | undefined) ?? buy.name,
            quantity: (data.quantity as number | undefined) ?? buy.quantity,
            buyPrice: (data.buyPrice as number | undefined) ?? buy.buyPrice,
          }
        : buy,
    )
    const oversold = findOversoldSymbol(proposedBuys, allSales)
    if (oversold) {
      return NextResponse.json(
        {
          error: `Cannot save: ${oversold.soldLots} lots of ${oversold.symbol} are sold but only ${oversold.boughtLots} bought`,
        },
        { status: 400 },
      )
    }

    const nextSymbol = (data.symbol as string | undefined) ?? existing.symbol
    const nextQuantity = (data.quantity as number | undefined) ?? existing.quantity
    const nextBuyPrice = (data.buyPrice as number | undefined) ?? existing.buyPrice
    const nextDate = (data.date as Date | undefined) ?? existing.date
    const nextNotes = notes !== undefined ? (notes ?? null) : existing.notes
    const nextWalletId = nextAlreadyOwned
      ? null
      : walletId !== undefined
        ? (walletId ?? null)
        : existing.walletId

    if (!nextAlreadyOwned && !nextWalletId) {
      return NextResponse.json({ error: "Wallet is required" }, { status: 400 })
    }

    const existingTransaction = (
      existing as typeof existing & { transaction?: { id: string } | null }
    ).transaction

    const updated = await prisma.$transaction(async (tx) => {
      const result = await tx.stock.update({ where: { id }, data })

      if (nextAlreadyOwned) {
        if (existingTransaction) {
          await tx.transaction.delete({ where: { id: existingTransaction.id } })
        }
      } else if (existingTransaction) {
        await tx.transaction.update({
          where: { id: existingTransaction.id },
          data: {
            type: "EXPENSE",
            category: STOCK_CATEGORY,
            amount: nextQuantity * nextBuyPrice,
            description: stockTransactionDescription(nextSymbol, nextQuantity, nextNotes),
            date: nextDate,
            walletId: nextWalletId as string,
          },
        })
      } else if (existing.syncTransaction) {
        await tx.transaction.create({
          data: {
            type: "EXPENSE",
            category: STOCK_CATEGORY,
            amount: nextQuantity * nextBuyPrice,
            description: stockTransactionDescription(nextSymbol, nextQuantity, nextNotes),
            date: nextDate,
            userId,
            walletId: nextWalletId as string,
            stockId: id,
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
      quantity: updated.quantity,
      buyPrice: updated.buyPrice,
      currentPrice: updated.currentPrice,
      lastPriceUpdated: updated.lastPriceUpdated?.toISOString() ?? null,
      date: updated.date.toISOString(),
      alreadyOwned: updated.alreadyOwned,
      walletId: updated.walletId,
      notes: updated.notes,
    })
  } catch (error) {
    console.error("Update stock error:", error)
    return NextResponse.json({ error: "Failed to update stock" }, { status: 500 })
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

    const existing = await prisma.stock.findUnique({ where: { id } })
    if (!existing || existing.userId !== userId) {
      return NextResponse.json({ error: "Not found" }, { status: 404 })
    }

    const [allBuys, allSales] = await Promise.all([
      prisma.stock.findMany({ where: { userId }, orderBy: { date: "asc" } }),
      prisma.stockSale.findMany({ where: { userId }, orderBy: { date: "asc" } }),
    ])
    const remainingBuys = allBuys.filter((buy) => buy.id !== id)
    const oversold = findOversoldSymbol(remainingBuys, allSales)
    if (oversold) {
      return NextResponse.json(
        {
          error: `Cannot delete: ${oversold.soldLots} lots of ${oversold.symbol} are sold but only ${oversold.boughtLots} would be bought`,
        },
        { status: 400 },
      )
    }

    await prisma.stock.delete({ where: { id } })
    await recordIdempotencyKey(req, userId)
    return NextResponse.json({ success: true })
  } catch (error) {
    console.error("Delete stock error:", error)
    return NextResponse.json({ error: "Failed to delete stock" }, { status: 500 })
  }
}
