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
 *
 * Gold and stock records are assets, not wallet money. Their linked
 * transactions are included through `transactions`.
 */
export async function getWalletBalanceAsOf(
  userId: string,
  wallet: WalletForBalance,
  cutoff?: Date,
): Promise<number> {
  const [transactions, transfers, walletEntries] = await Promise.all([
    prisma.transaction.findMany({
      where: { userId, walletId: wallet.id },
      select: { walletId: true, type: true, amount: true, date: true },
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
      transfers,
      walletEntries,
    },
    cutoff,
  )

  return balances.get(wallet.id) ?? 0
}
