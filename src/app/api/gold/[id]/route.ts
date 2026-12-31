import { NextResponse } from "next/server"
import { withProUser } from "@/lib/api-handler"
import { prisma } from "@/lib/prisma"
import { updateGoldSchema, safeParseBody } from "@/lib/validation"
import { validateGoldChange } from "@/lib/gold"
import { shortCircuitIdempotent, recordIdempotencyKey } from "@/lib/idempotency"
import { checkWalletForWrite } from "@/lib/wallet-access"
import {
  goldTransactionCategory,
  goldTransactionDescription,
  goldTransactionType,
} from "@/lib/asset-transactions"

export const PATCH = withProUser(PATCH_handler)

async function PATCH_handler(
  userId: string,
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params

  try {
    const replayed = await shortCircuitIdempotent(req, userId)
    if (replayed) return replayed

    const existing = await prisma.goldDeposit.findUnique({
      where: { id },
      include: { transaction: true },
    })
    if (!existing || existing.userId !== userId) {
      return NextResponse.json({ error: "Not found" }, { status: 404 })
    }

    const parsed = await safeParseBody(req, updateGoldSchema)
    if ("error" in parsed) return parsed.error

    const { type, weightGram, pricePerGram, totalAmount, date, alreadyOwned, walletId, notes } =
      parsed.data
    const nextAlreadyOwned = alreadyOwned ?? existing.alreadyOwned
    const data: Record<string, unknown> = {}
    if (type !== undefined) data.type = type
    if (weightGram !== undefined) data.weightGram = weightGram
    if (pricePerGram !== undefined) data.pricePerGram = pricePerGram
    if (totalAmount !== undefined) data.totalAmount = totalAmount
    if (date !== undefined) data.date = new Date(date)
    if (alreadyOwned !== undefined) data.alreadyOwned = alreadyOwned
    if (notes !== undefined) data.notes = notes

    if (nextAlreadyOwned) {
      data.walletId = null
    } else if (walletId !== undefined) {
      if (!walletId) {
        return NextResponse.json({ error: "Wallet is required" }, { status: 400 })
      }
      const walletCheck = await checkWalletForWrite(userId, walletId, {
        allowArchivedId: existing.walletId,
      })
      if (!walletCheck.ok) {
        return NextResponse.json({ error: walletCheck.error }, { status: walletCheck.status })
      }
      data.walletId = walletId
    } else if (!existing.walletId) {
      return NextResponse.json({ error: "Wallet is required" }, { status: 400 })
    }

    // When the type or weight changes, reject the edit if it would sell more
    // gold than the user holds (compared with the position before this edit).
    if (type !== undefined || weightGram !== undefined) {
      const others = await prisma.goldDeposit.findMany({
        where: { userId: userId, NOT: { id } },
        select: { type: true, weightGram: true, totalAmount: true },
      })
      const existingEntry = {
        type: existing.type,
        weightGram: existing.weightGram,
        totalAmount: existing.totalAmount,
      }
      const effectiveEntry = {
        type: type ?? existing.type,
        weightGram: weightGram ?? existing.weightGram,
        totalAmount: existing.totalAmount,
      }
      const validation = validateGoldChange([...others, existingEntry], [...others, effectiveEntry])
      if (!validation.allowed) {
        return NextResponse.json(
          {
            error: `Cannot sell more gold than you hold (you hold ${validation.heldWeight} g of gold)`,
          },
          { status: 400 },
        )
      }
    }

    const nextType = (data.type as "BUY" | "SELL" | undefined) ?? existing.type
    const nextWeight = (data.weightGram as number | undefined) ?? existing.weightGram
    const nextTotal = (data.totalAmount as number | undefined) ?? existing.totalAmount
    const nextDate = (data.date as Date | undefined) ?? existing.date
    const nextNotes = notes !== undefined ? (notes ?? null) : existing.notes
    const nextWalletId = nextAlreadyOwned
      ? null
      : walletId !== undefined
        ? (walletId ?? null)
        : existing.walletId

    if (!nextAlreadyOwned && !nextWalletId) {
      return NextResponse.json({ error: "Wallet is required" }, { status: 400 })
    }

    const existingTransaction = (
      existing as typeof existing & { transaction?: { id: string } | null }
    ).transaction

    const updated = await prisma.$transaction(async (tx) => {
      const result = await tx.goldDeposit.update({
        where: { id },
        data,
      })

      if (nextAlreadyOwned) {
        if (existingTransaction) {
          await tx.transaction.delete({ where: { id: existingTransaction.id } })
        }
      } else if (existingTransaction) {
        await tx.transaction.update({
          where: { id: existingTransaction.id },
          data: {
            type: goldTransactionType(nextType),
            category: goldTransactionCategory(nextType),
            amount: nextTotal,
            description: goldTransactionDescription(nextType, nextWeight, nextNotes),
            date: nextDate,
            walletId: nextWalletId as string,
          },
        })
      } else if (existing.syncTransaction) {
        await tx.transaction.create({
          data: {
            type: goldTransactionType(nextType),
            category: goldTransactionCategory(nextType),
            amount: nextTotal,
            description: goldTransactionDescription(nextType, nextWeight, nextNotes),
            date: nextDate,
            userId,
            walletId: nextWalletId as string,
            goldDepositId: id,
          },
        })
      }

      return result
    })

    await recordIdempotencyKey(req, userId)

    return NextResponse.json({
      id: updated.id,
      type: updated.type,
      weightGram: updated.weightGram,
      pricePerGram: updated.pricePerGram,
      totalAmount: updated.totalAmount,
      date: updated.date.toISOString(),
      alreadyOwned: updated.alreadyOwned,
      walletId: updated.walletId,
      notes: updated.notes,
    })
  } catch (error) {
    console.error("Update gold deposit error:", error)
    return NextResponse.json({ error: "Failed to update gold record" }, { status: 500 })
  }
}

export const DELETE = withProUser(DELETE_handler)

async function DELETE_handler(
  userId: string,
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params

  try {
    const replayed = await shortCircuitIdempotent(req, userId)
    if (replayed) return replayed

    const existing = await prisma.goldDeposit.findUnique({ where: { id } })
    if (!existing || existing.userId !== userId) {
      return NextResponse.json({ error: "Not found" }, { status: 404 })
    }

    await prisma.goldDeposit.delete({ where: { id } })
    await recordIdempotencyKey(req, userId)
    return NextResponse.json({ success: true })
  } catch (error) {
    console.error("Delete gold deposit error:", error)
    return NextResponse.json({ error: "Failed to delete gold record" }, { status: 500 })
  }
}
