import { NextResponse } from "next/server"
import { withUser } from "@/lib/api-handler"
import { prisma } from "@/lib/prisma"
import { createWalletSchema, safeParseBody } from "@/lib/validation"
import { rateLimit } from "@/lib/rate-limit"
import { shortCircuitIdempotent, recordIdempotencyKey } from "@/lib/idempotency"
import { computeWalletBalances, computeCashOnHand } from "@/lib/wallets"

export const GET = withUser(GET_handler)

async function GET_handler(userId: string) {
  try {
    const [wallets, transactions, goldDeposits, stocks, stockSales, transfers, walletEntries] =
      await Promise.all([
        prisma.wallet.findMany({
          where: { userId },
          orderBy: [{ archived: "asc" }, { name: "asc" }],
        }),
        prisma.transaction.findMany({
          where: { userId },
          select: { walletId: true, type: true, amount: true },
        }),
        prisma.goldDeposit.findMany({
          where: { userId },
          select: { walletId: true, type: true, totalAmount: true, alreadyOwned: true },
        }),
        prisma.stock.findMany({
          where: { userId },
          select: { walletId: true, quantity: true, buyPrice: true, alreadyOwned: true },
        }),
        prisma.stockSale.findMany({
          where: { userId },
          select: { walletId: true, lots: true, pricePerLot: true },
        }),
        prisma.transfer.findMany({
          where: { userId },
          select: { fromWalletId: true, toWalletId: true, amount: true, fee: true },
        }),
        prisma.walletEntry.findMany({
          where: { wallet: { userId } },
          select: { walletId: true, amount: true, date: true },
        }),
      ])

    const balances = computeWalletBalances({
      wallets,
      transactions,
      goldDeposits,
      stocks,
      stockSales,
      transfers,
      walletEntries,
    })

    const payload = wallets.map((wallet) => ({
      id: wallet.id,
      name: wallet.name,
      type: wallet.type,
      openingBalance: wallet.openingBalance,
      archived: wallet.archived,
      balance: balances.get(wallet.id) ?? 0,
      createdAt: wallet.createdAt.toISOString(),
      updatedAt: wallet.updatedAt.toISOString(),
    }))

    const totalWalletBalance = payload.reduce((sum, w) => sum + w.balance, 0)
    const cashOnHand = computeCashOnHand({
      wallets,
      transactions,
      goldDeposits,
      stocks,
      stockSales,
      transfers,
      walletEntries,
    })

    return NextResponse.json({ wallets: payload, totalWalletBalance, cashOnHand })
  } catch (error) {
    console.error("List wallets error:", error)
    return NextResponse.json({ error: "Failed to load wallets" }, { status: 500 })
  }
}

export const POST = withUser(POST_handler)

async function POST_handler(userId: string, req: Request) {
  const limiter = await rateLimit(`wallets:${userId}`, { limit: 20, windowMs: 60_000 })
  if (!limiter.allowed) {
    return NextResponse.json({ error: "Too many requests. Please slow down." }, { status: 429 })
  }

  try {
    const replayed = await shortCircuitIdempotent(req, userId)
    if (replayed) return replayed

    const parsed = await safeParseBody(req, createWalletSchema)
    if ("error" in parsed) return parsed.error

    const { name, type, openingBalance } = parsed.data

    const duplicate = await prisma.wallet.findFirst({
      where: { userId, name: { equals: name, mode: "insensitive" } },
      select: { id: true },
    })
    if (duplicate) {
      return NextResponse.json({ error: "A wallet with this name already exists" }, { status: 409 })
    }

    const wallet = await prisma.wallet.create({
      data: { name, type, openingBalance: openingBalance ?? 0, userId },
    })

    await recordIdempotencyKey(req, userId)

    return NextResponse.json(
      {
        id: wallet.id,
        name: wallet.name,
        type: wallet.type,
        openingBalance: wallet.openingBalance,
        archived: wallet.archived,
        balance: wallet.openingBalance,
      },
      { status: 201 },
    )
  } catch (error) {
    console.error("Create wallet error:", error)
    return NextResponse.json({ error: "Failed to create wallet" }, { status: 500 })
  }
}
