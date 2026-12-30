import { NextResponse } from "next/server"
import { withUser } from "@/lib/api-handler"
import { prisma } from "@/lib/prisma"
import { updateTransferSchema, safeParseBody } from "@/lib/validation"
import { shortCircuitIdempotent, recordIdempotencyKey } from "@/lib/idempotency"
import { checkWalletForWrite } from "@/lib/wallet-access"

async function getOwnedTransfer(id: string, userId: string) {
  const transfer = await prisma.transfer.findUnique({
    where: { id },
    include: { feeTransaction: true },
  })
  if (!transfer || transfer.userId !== userId) return null
  return transfer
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

    const existing = await getOwnedTransfer(id, userId)
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 })
    }

    const parsed = await safeParseBody(req, updateTransferSchema)
    if ("error" in parsed) return parsed.error

    const { fromWalletId, toWalletId, amount, fee, date, notes } = parsed.data
    const nextFrom = fromWalletId ?? existing.fromWalletId
    const nextTo = toWalletId ?? existing.toWalletId
    const nextFee = fee ?? existing.fee
    const nextDate = date ? new Date(date) : existing.date

    if (nextFrom === nextTo) {
      return NextResponse.json(
        { error: "Source and destination wallets must be different" },
        { status: 400 },
      )
    }

    if (fromWalletId !== undefined) {
      const check = await checkWalletForWrite(userId, nextFrom)
      if (!check.ok) return NextResponse.json({ error: check.error }, { status: check.status })
    }
    if (toWalletId !== undefined) {
      const check = await checkWalletForWrite(userId, nextTo)
      if (!check.ok) return NextResponse.json({ error: check.error }, { status: check.status })
    }

    const updated = await prisma.$transaction(async (tx) => {
      const transfer = await tx.transfer.update({
        where: { id },
        data: {
          ...(fromWalletId !== undefined ? { fromWalletId: nextFrom } : {}),
          ...(toWalletId !== undefined ? { toWalletId: nextTo } : {}),
          ...(amount !== undefined ? { amount } : {}),
          ...(fee !== undefined ? { fee: nextFee } : {}),
          ...(date !== undefined ? { date: nextDate } : {}),
          ...(notes !== undefined ? { notes: notes ?? null } : {}),
        },
      })

      if (nextFee > 0) {
        if (existing.feeTransaction) {
          await tx.transaction.update({
            where: { id: existing.feeTransaction.id },
            data: {
              amount: nextFee,
              date: nextDate,
              walletId: nextFrom,
            },
          })
        } else {
          await tx.transaction.create({
            data: {
              type: "EXPENSE",
              category: "ADMIN_FEE",
              amount: nextFee,
              description: "Admin fee for transfer",
              date: nextDate,
              userId,
              walletId: nextFrom,
              transferId: id,
            },
          })
        }
      } else if (existing.feeTransaction) {
        await tx.transaction.delete({ where: { id: existing.feeTransaction.id } })
      }

      return transfer
    })

    await recordIdempotencyKey(req, userId)

    return NextResponse.json({
      id: updated.id,
      fromWalletId: updated.fromWalletId,
      toWalletId: updated.toWalletId,
      amount: updated.amount,
      fee: updated.fee,
      date: updated.date.toISOString(),
      notes: updated.notes,
    })
  } catch (error) {
    console.error("Update transfer error:", error)
    return NextResponse.json({ error: "Failed to update transfer" }, { status: 500 })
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
    const replayed = await shortCircuitIdempotent(req, userId)
    if (replayed) return replayed

    const existing = await getOwnedTransfer(id, userId)
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 })
    }

    // The linked Admin fee transaction is removed by the database cascade.
    await prisma.transfer.delete({ where: { id } })
    await recordIdempotencyKey(req, userId)
    return NextResponse.json({ success: true })
  } catch (error) {
    console.error("Delete transfer error:", error)
    return NextResponse.json({ error: "Failed to delete transfer" }, { status: 500 })
  }
}
