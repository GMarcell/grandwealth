import { NextResponse } from "next/server"
import { withUser } from "@/lib/api-handler"
import { prisma } from "@/lib/prisma"
import { recordIdempotencyKey, shortCircuitIdempotent } from "@/lib/idempotency"

export const DELETE = withUser(DELETE_handler)

async function DELETE_handler(
  userId: string,
  req: Request,
  { params }: { params: Promise<{ id: string; entryId: string }> },
) {
  const { id, entryId } = await params

  try {
    const replayed = await shortCircuitIdempotent(req, userId)
    if (replayed) return replayed

    const entry = await prisma.walletEntry.findUnique({
      where: { id: entryId },
      include: { wallet: { select: { id: true, userId: true, archived: true } } },
    })

    if (!entry || entry.walletId !== id || entry.wallet.userId !== userId) {
      return NextResponse.json({ error: "Adjustment not found" }, { status: 404 })
    }

    if (entry.kind !== "RECONCILIATION") {
      return NextResponse.json(
        { error: "Migrated savings entries cannot be deleted as adjustments" },
        { status: 400 },
      )
    }

    // An archived wallet must keep its zero balance.
    if (entry.wallet.archived) {
      return NextResponse.json(
        { error: "Adjustments on archived wallets cannot be deleted" },
        { status: 400 },
      )
    }

    await prisma.walletEntry.delete({ where: { id: entryId } })
    await recordIdempotencyKey(req, userId)

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error("Delete wallet adjustment error:", error)
    return NextResponse.json({ error: "Failed to delete adjustment" }, { status: 500 })
  }
}
