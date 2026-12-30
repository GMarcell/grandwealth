import { NextResponse } from "next/server"
import { withUser } from "@/lib/api-handler"
import { prisma } from "@/lib/prisma"
import { computeNetWorthHistory } from "@/lib/wealth-history"
import { computeGoldPortfolio } from "@/lib/gold"
import { fetchGoldPriceIdr } from "@/lib/prices"

/**
 * GET /api/net-worth?months=12
 * Returns a month-by-month net-worth series computed from the user's records.
 */
export const GET = withUser(GET_handler)

async function GET_handler(userId: string, req: Request) {
  const url = new URL(req.url)
  const monthsParam = parseInt(url.searchParams.get("months") ?? "12", 10)
  const months = Math.min(36, Math.max(3, isNaN(monthsParam) ? 12 : monthsParam))

  try {
    const [user, transactions, goldDeposits, stocks, stockSales, wallets, transfers, bankSavings, loans] =
      await Promise.all([
        prisma.user.findUnique({
          where: { id: userId },
          select: { budgetStartDay: true },
        }),
        prisma.transaction.findMany({
          where: { userId: userId },
          select: { type: true, amount: true, date: true, walletId: true },
          orderBy: { date: "asc" },
        }),
        prisma.goldDeposit.findMany({
          where: { userId: userId },
          select: {
            type: true,
            weightGram: true,
            totalAmount: true,
            date: true,
            alreadyOwned: true,
            walletId: true,
          },
          orderBy: { date: "asc" },
        }),
        prisma.stock.findMany({
          where: { userId: userId },
          select: {
            symbol: true,
            name: true,
            quantity: true,
            buyPrice: true,
            currentPrice: true,
            date: true,
            alreadyOwned: true,
            walletId: true,
          },
          orderBy: { date: "asc" },
        }),
        prisma.stockSale.findMany({
          where: { userId: userId },
          select: {
            symbol: true,
            name: true,
            lots: true,
            pricePerLot: true,
            date: true,
            walletId: true,
          },
          orderBy: { date: "asc" },
        }),
        prisma.wallet.findMany({
          where: { userId: userId },
          select: { id: true, type: true, openingBalance: true, archived: true },
        }),
        prisma.transfer.findMany({
          where: { userId: userId },
          select: { fromWalletId: true, toWalletId: true, amount: true, fee: true, date: true },
          orderBy: { date: "asc" },
        }),
        prisma.bankSaving.findMany({
          where: { userId: userId },
          select: { type: true, amount: true, date: true, alreadyOwned: true },
          orderBy: { date: "asc" },
        }),
        prisma.loan.findMany({
          where: { userId: userId },
          select: { startDate: true, remainingBalance: true },
        }),
      ])

    const heldGoldWeight = computeGoldPortfolio(goldDeposits).totalWeight
    let goldPricePerGram: number | null = null
    if (heldGoldWeight > 0) {
      try {
        const price = await fetchGoldPriceIdr({ maxAgeMs: 5 * 60 * 1000 })
        goldPricePerGram = price.pricePerGramIdr
      } catch {
        console.warn("Could not fetch gold price for net-worth history; using cost basis")
      }
    }

    const history = computeNetWorthHistory({
      transactions,
      goldDeposits,
      stocks,
      stockSales,
      wallets,
      transfers,
      bankSavings,
      loans,
      goldPricePerGram,
      months,
      startDay: user?.budgetStartDay ?? 1,
    })

    const latest = history[history.length - 1] ?? null

    return NextResponse.json({
      months,
      history,
      latest,
      goldPricePerGram,
    })
  } catch (error) {
    console.error("Net worth history error:", error)
    return NextResponse.json({ error: "Failed to compute net worth history" }, { status: 500 })
  }
}
