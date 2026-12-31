import { NextResponse } from "next/server"
import { withUser } from "@/lib/api-handler"
import { prisma } from "@/lib/prisma"
import { updateWalletSchema, safeParseBody } from "@/lib/validation"
import { shortCircuitIdempotent, recordIdempotencyKey } from "@/lib/idempotency"
import { computeWalletBalances } from "@/lib/wallets"

async function getOwnedWallet(id: string, userId: string) {
  const wallet = await prisma.wallet.findUnique({ where: { id } })
  if (!wallet || wallet.userId !== userId) return null
  return wallet
}

async function getWalletBalance(id: string, userId: string): Promise<number> {
  const [wallet, transactions, goldDeposits, stocks, stockSales, transfers, walletEntries] =
    await Promise.all([
      prisma.wallet.findUnique({ where: { id } }),
      prisma.transaction.findMany({
        where: { userId, walletId: id },
        select: { walletId: true, type: true, amount: true },
      }),
      prisma.goldDeposit.findMany({
        where: { userId, walletId: id },
        select: { walletId: true, type: true, totalAmount: true, alreadyOwned: true },
      }),
      prisma.stock.findMany({
        where: { userId, walletId: id },
        select: { walletId: true, quantity: true, buyPrice: true, alreadyOwned: true },
      }),
      prisma.stockSale.findMany({
        where: { userId, walletId: id },
        select: { walletId: true, lots: true, pricePerLot: true },
      }),
      prisma.transfer.findMany({
        where: { userId, OR: [{ fromWalletId: id }, { toWalletId: id }] },
        select: { fromWalletId: true, toWalletId: true, amount: true, fee: true },
      }),
      prisma.walletEntry.findMany({
        where: { walletId: id, wallet: { userId } },
        select: { walletId: true, amount: true, date: true },
      }),
    ])

  if (!wallet) return 0
  const balances = computeWalletBalances({
    wallets: [wallet],
    transactions,
    goldDeposits,
    stocks,
    stockSales,
    transfers,
    walletEntries,
  })
  return balances.get(wallet.id) ?? 0
}

export const PATCH = withUser(PATCH_handler)

async function PATCH_handler(
  userId: string,
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params

  try {
    const replayed = await shortCircuitIdempotent(req, userId)
    if (replayed) return replayed

    const existing = await getOwnedWallet(id, userId)
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 })
    }

    const parsed = await safeParseBody(req, updateWalletSchema)
    if ("error" in parsed) return parsed.error

    const { name, type, openingBalance, archived } = parsed.data

    if (name !== undefined) {
      const duplicate = await prisma.wallet.findFirst({
        where: {
          userId,
          id: { not: id },
          name: { equals: name, mode: "insensitive" },
        },
        select: { id: true },
      })
      if (duplicate) {
        return NextResponse.json(
          { error: "A wallet with this name already exists" },
          { status: 409 },
        )
      }
    }

    if (openingBalance !== undefined) {
      // New wallets cannot have a negative opening balance. The migrated Bank
      // wallet may keep its negative opening balance and stay editable.
      const allowsNegative = existing.openingBalance < 0
      if (openingBalance < 0 && !allowsNegative) {
        return NextResponse.json({ error: "Opening balance must be 0 or greater" }, { status: 400 })
      }
      if (existing.archived && openingBalance !== existing.openingBalance) {
        return NextResponse.json(
          { error: "Archived wallets cannot change balance" },
          { status: 400 },
        )
      }
    }

    if (archived === true && !existing.archived) {
      const balance = await getWalletBalance(id, userId)
      if (Math.abs(balance) > 0.000001) {
        return NextResponse.json(
          { error: "Wallet balance must be zero before archiving" },
          { status: 400 },
        )
      }
    }

    const data: Record<string, unknown> = {}
    if (name !== undefined) data.name = name
    if (type !== undefined) data.type = type
    if (openingBalance !== undefined) data.openingBalance = openingBalance
    if (archived !== undefined) data.archived = archived

    const updated = await prisma.wallet.update({ where: { id }, data })
    await recordIdempotencyKey(req, userId)

    const balance = await getWalletBalance(id, userId)
    return NextResponse.json({
      id: updated.id,
      name: updated.name,
      type: updated.type,
      openingBalance: updated.openingBalance,
      archived: updated.archived,
      balance,
    })
  } catch (error) {
    console.error("Update wallet error:", error)
    return NextResponse.json({ error: "Failed to update wallet" }, { status: 500 })
  }
}
