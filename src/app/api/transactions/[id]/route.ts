import { NextResponse } from "next/server"
import { withUser } from "@/lib/api-handler"
import { prisma } from "@/lib/prisma"
import { updateTransactionSchema, safeParseBody } from "@/lib/validation"
import { shortCircuitIdempotent, recordIdempotencyKey } from "@/lib/idempotency"
import { checkWalletForWrite } from "@/lib/wallet-access"

export const PATCH = withUser(PATCH_handler)

async function PATCH_handler(
  userId: string,
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params

  try {
    // Replayed offline write: the original already applied, so skip the update.
    const replayed = await shortCircuitIdempotent(req, userId)
    if (replayed) return replayed

    const existing = await prisma.transaction.findUnique({ where: { id } })
    if (!existing || existing.userId !== userId) {
      return NextResponse.json({ error: "Not found" }, { status: 404 })
    }

    if (existing.transferId || existing.dividendId) {
      return NextResponse.json(
        { error: "This transaction is linked to a transfer or dividend. Edit that record instead." },
        { status: 400 },
      )
    }

    const parsed = await safeParseBody(req, updateTransactionSchema)
    if ("error" in parsed) return parsed.error

    const { type, category, amount, description, date, walletId } = parsed.data
    const data: Record<string, unknown> = {}
    if (type !== undefined) data.type = type
    if (category !== undefined) data.category = category
    if (amount !== undefined) data.amount = amount
    if (description !== undefined) data.description = description
    if (date !== undefined) data.date = new Date(date)
    if (walletId !== undefined) {
      const walletCheck = await checkWalletForWrite(userId, walletId, {
        allowArchivedId: existing.walletId,
      })
      if (!walletCheck.ok) {
        return NextResponse.json({ error: walletCheck.error }, { status: walletCheck.status })
      }
      data.walletId = walletId
    }

    const updated = await prisma.transaction.update({
      where: { id },
      data,
    })

    await recordIdempotencyKey(req, userId)

    return NextResponse.json({
      id: updated.id,
      type: updated.type,
      category: updated.category,
      amount: updated.amount,
      description: updated.description,
      notes: updated.notes,
      date: updated.date.toISOString(),
      walletId: updated.walletId,
    })
  } catch (error) {
    console.error("Update transaction error:", error)
    return NextResponse.json({ error: "Failed to update transaction" }, { status: 500 })
  }
}

export const DELETE = withUser(DELETE_handler)

async function DELETE_handler(
  userId: string,
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params

  try {
    // Replayed offline delete: the original already applied.
    const replayed = await shortCircuitIdempotent(req, userId)
    if (replayed) return replayed

    const existing = await prisma.transaction.findUnique({ where: { id } })
    if (!existing || existing.userId !== userId) {
      return NextResponse.json({ error: "Not found" }, { status: 404 })
    }

    if (existing.transferId || existing.dividendId) {
      return NextResponse.json(
        { error: "This transaction is linked to a transfer or dividend. Delete that record instead." },
        { status: 400 },
      )
    }

    await prisma.transaction.delete({ where: { id } })
    await recordIdempotencyKey(req, userId)
    return NextResponse.json({ success: true })
  } catch (error) {
    console.error("Delete transaction error:", error)
    return NextResponse.json({ error: "Failed to delete transaction" }, { status: 500 })
  }
}
