import { prisma } from "@/lib/prisma"
import { computeWalletBalances, type WalletType } from "@/lib/wallets"

type WalletForBalance = {
  id: string
  type: WalletType
  openingBalance: number
  archived?: boolean
}

/**
 * Fetch every record that can change one wallet's balance and calculate that
 * balance. With a cutoff, only records on or before that instant count.
 */
export async function getWalletBalanceAsOf(
  userId: string,
  wallet: WalletForBalance,
  cutoff?: Date,
): Promise<number> {
  const [transactions, goldDeposits, stocks, stockSales, transfers, walletEntries] =
    await Promise.all([
      prisma.transaction.findMany({
        where: { userId, walletId: wallet.id },
        select: { walletId: true, type: true, amount: true, date: true },
      }),
      prisma.goldDeposit.findMany({
        where: { userId, walletId: wallet.id },
        select: {
          walletId: true,
          type: true,
          totalAmount: true,
          alreadyOwned: true,
          date: true,
        },
      }),
      prisma.stock.findMany({
        where: { userId, walletId: wallet.id },
        select: {
          walletId: true,
          quantity: true,
          buyPrice: true,
          alreadyOwned: true,
          date: true,
        },
      }),
      prisma.stockSale.findMany({
        where: { userId, walletId: wallet.id },
        select: { walletId: true, lots: true, pricePerLot: true, date: true },
      }),
      prisma.transfer.findMany({
        where: { userId, OR: [{ fromWalletId: wallet.id }, { toWalletId: wallet.id }] },
        select: {
          fromWalletId: true,
          toWalletId: true,
          amount: true,
          fee: true,
          date: true,
        },
      }),
      prisma.walletEntry.findMany({
        where: { walletId: wallet.id, wallet: { userId } },
        select: { walletId: true, amount: true, date: true },
      }),
    ])

  const balances = computeWalletBalances(
    {
      wallets: [wallet],
      transactions,
      goldDeposits,
      stocks,
      stockSales,
      transfers,
      walletEntries,
    },
    cutoff,
  )

  return balances.get(wallet.id) ?? 0
}
