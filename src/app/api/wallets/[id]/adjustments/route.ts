import { NextResponse } from "next/server"
import { withUser } from "@/lib/api-handler"
import { prisma } from "@/lib/prisma"

async function getOwnedWallet(id: string, userId: string) {
  const wallet = await prisma.wallet.findUnique({ where: { id } })
  if (!wallet || wallet.userId !== userId) return null
  return wallet
}

export const GET = withUser(GET_handler)

async function GET_handler(
  userId: string,
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params

  try {
    const wallet = await getOwnedWallet(id, userId)
    if (!wallet) return NextResponse.json({ error: "Wallet not found" }, { status: 404 })

    // Migrated savings entries are not adjustments and stay out of this list.
    const entries = await prisma.walletEntry.findMany({
      where: { walletId: wallet.id, kind: "RECONCILIATION" },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    })

    return NextResponse.json({
      wallet: { id: wallet.id, name: wallet.name, archived: wallet.archived },
      adjustments: entries.map((entry) => ({
        id: entry.id,
        walletId: entry.walletId,
        amount: entry.amount,
        date: entry.date.toISOString(),
        kind: entry.kind,
        recordedBalance: entry.recordedBalance,
        realBalance: entry.realBalance,
        note: entry.note,
        createdAt: entry.createdAt.toISOString(),
      })),
    })
  } catch (error) {
    console.error("List wallet adjustments error:", error)
    return NextResponse.json({ error: "Failed to load adjustments" }, { status: 500 })
  }
}
