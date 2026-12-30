import { NextResponse } from "next/server"
import { withProUser } from "@/lib/api-handler"
import { prisma } from "@/lib/prisma"
import { updateDividendSchema, safeParseBody } from "@/lib/validation"
import { shortCircuitIdempotent, recordIdempotencyKey } from "@/lib/idempotency"
import { checkWalletForWrite } from "@/lib/wallet-access"

async function getOwnedDividend(id: string, userId: string) {
  const dividend = await prisma.dividend.findUnique({
    where: { id },
    include: {
      stock: { select: { symbol: true, name: true } },
      transaction: { select: { id: true } },
    },
  })
  if (!dividend || dividend.userId !== userId) return null
  return dividend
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

    const existing = await getOwnedDividend(id, userId)
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 })
    }

    const parsed = await safeParseBody(req, updateDividendSchema)
    if ("error" in parsed) return parsed.error

    const { stockId, amount, date, walletId, notes } = parsed.data

    // Verify a re-pointed stock belongs to this user.
    let targetStockSymbol = existing.stock.symbol
    if (stockId !== undefined) {
      const stock = await prisma.stock.findUnique({ where: { id: stockId } })
      if (!stock || stock.userId !== userId) {
        return NextResponse.json({ error: "Stock not found" }, { status: 404 })
      }
      targetStockSymbol = stock.symbol
    }

    // Past dividends (walletId NULL) have no wallet effect. Editing them must
    // not add a wallet transaction after the fact.
    const hasWalletEffect = existing.walletId != null
    let nextWalletId: string | null = existing.walletId
    if (hasWalletEffect && walletId !== undefined) {
      const walletCheck = await checkWalletForWrite(userId, walletId, {
        allowArchivedId: existing.walletId,
      })
      if (!walletCheck.ok) {
        return NextResponse.json({ error: walletCheck.error }, { status: walletCheck.status })
      }
      nextWalletId = walletId
    }

    const data: Record<string, unknown> = {}
    if (stockId !== undefined) data.stockId = stockId
    if (amount !== undefined) data.amount = amount
    if (date !== undefined) data.date = new Date(date)
    if (notes !== undefined) data.notes = notes
    if (hasWalletEffect && walletId !== undefined) data.walletId = walletId

    const dividend = await prisma.$transaction(async (tx) => {
      const updated = await tx.dividend.update({
        where: { id },
        data,
        include: { stock: { select: { symbol: true, name: true } } },
      })

      if (hasWalletEffect && nextWalletId) {
        const txDate = date !== undefined ? new Date(date) : updated.date
        const txAmount = amount !== undefined ? amount : updated.amount
        if (existing.transaction) {
          await tx.transaction.update({
            where: { id: existing.transaction.id },
            data: {
              type: "INCOME",
              category: "DIVIDEND",
              amount: txAmount,
              date: txDate,
              walletId: nextWalletId,
              description: `Dividend: ${targetStockSymbol}`,
            },
          })
        } else {
          await tx.transaction.create({
            data: {
              type: "INCOME",
              category: "DIVIDEND",
              amount: txAmount,
              date: txDate,
              description: `Dividend: ${targetStockSymbol}`,
              userId,
              walletId: nextWalletId,
              dividendId: updated.id,
            },
          })
        }
      }

      return updated
    })

    await recordIdempotencyKey(req, userId)

    return NextResponse.json({
      id: dividend.id,
      stockId: dividend.stockId,
      symbol: dividend.stock.symbol,
      stockName: dividend.stock.name,
      amount: dividend.amount,
      date: dividend.date.toISOString(),
      notes: dividend.notes,
      walletId: dividend.walletId,
    })
  } catch (error) {
    console.error("Update dividend error:", error)
    return NextResponse.json({ error: "Failed to update dividend" }, { status: 500 })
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

    const existing = await getOwnedDividend(id, userId)
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 })
    }

    // The linked income transaction is removed by the database cascade.
    await prisma.dividend.delete({ where: { id } })
    await recordIdempotencyKey(req, userId)
    return NextResponse.json({ success: true })
  } catch (error) {
    console.error("Delete dividend error:", error)
    return NextResponse.json({ error: "Failed to delete dividend" }, { status: 500 })
  }
}
