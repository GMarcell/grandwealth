import { NextResponse } from "next/server"
import { withProUser } from "@/lib/api-handler"
import { prisma } from "@/lib/prisma"
import { createDividendSchema, safeParseBody } from "@/lib/validation"
import { rateLimit } from "@/lib/rate-limit"
import { shortCircuitIdempotent, recordIdempotencyKey } from "@/lib/idempotency"
import { checkWalletForWrite } from "@/lib/wallet-access"

export const GET = withProUser(GET_handler)

async function GET_handler(userId: string) {
  const dividends = await prisma.dividend.findMany({
    where: { userId: userId },
    include: {
      stock: { select: { symbol: true, name: true } },
      wallet: { select: { name: true } },
    },
    orderBy: { date: "desc" },
    take: 100,
  })

  const totalAmount = dividends.reduce((sum, d) => sum + d.amount, 0)

  return NextResponse.json({
    data: dividends.map((d) => ({
      id: d.id,
      stockId: d.stockId,
      symbol: d.stock.symbol,
      stockName: d.stock.name,
      amount: d.amount,
      date: d.date.toISOString(),
      notes: d.notes,
      walletId: d.walletId,
      walletName: (d as { wallet?: { name: string } | null }).wallet?.name ?? null,
    })),
    totalAmount,
  })
}

export const POST = withProUser(POST_handler)

async function POST_handler(userId: string, req: Request) {
  const limiter = await rateLimit(`dividends:${userId}`, {
    limit: 30,
    windowMs: 60_000,
  })
  if (!limiter.allowed) {
    return NextResponse.json({ error: "Too many requests. Please slow down." }, { status: 429 })
  }

  try {
    const replayed = await shortCircuitIdempotent(req, userId)
    if (replayed) return replayed

    const parsed = await safeParseBody(req, createDividendSchema)
    if ("error" in parsed) return parsed.error

    const { stockId, amount, date, walletId, notes } = parsed.data

    if (!walletId) {
      return NextResponse.json({ error: "Wallet is required" }, { status: 400 })
    }

    const walletCheck = await checkWalletForWrite(userId, walletId)
    if (!walletCheck.ok) {
      return NextResponse.json({ error: walletCheck.error }, { status: walletCheck.status })
    }

    // Verify the stock belongs to the user.
    const stock = await prisma.stock.findUnique({ where: { id: stockId } })
    if (!stock || stock.userId !== userId) {
      return NextResponse.json({ error: "Stock not found" }, { status: 404 })
    }

    const dividendDate = date ? new Date(date) : new Date()

    const dividend = await prisma.$transaction(async (tx) => {
      const created = await tx.dividend.create({
        data: {
          stockId,
          amount,
          date: dividendDate,
          walletId,
          notes: notes ?? null,
          userId: userId,
        },
      })

      // One income transaction in the chosen wallet. The dividend record
      // itself never adds to the wallet, so the amount is counted once.
      await tx.transaction.create({
        data: {
          type: "INCOME",
          category: "DIVIDEND",
          amount,
          description: `Dividend: ${stock.symbol}`,
          date: dividendDate,
          userId,
          walletId,
          dividendId: created.id,
        },
      })

      return created
    })

    await recordIdempotencyKey(req, userId)

    return NextResponse.json(
      {
        id: dividend.id,
        stockId: dividend.stockId,
        symbol: stock.symbol,
        stockName: stock.name,
        amount: dividend.amount,
        date: dividend.date.toISOString(),
        notes: dividend.notes,
        walletId: dividend.walletId,
      },
      { status: 201 },
    )
  } catch (error) {
    console.error("Create dividend error:", error)
    return NextResponse.json({ error: "Failed to create dividend" }, { status: 500 })
  }
}
