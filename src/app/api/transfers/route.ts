import { NextResponse } from "next/server"
import { withUser } from "@/lib/api-handler"
import { prisma } from "@/lib/prisma"
import { createTransferSchema, safeParseBody } from "@/lib/validation"
import { rateLimit } from "@/lib/rate-limit"
import { shortCircuitIdempotent, recordIdempotencyKey } from "@/lib/idempotency"
import { checkWalletForWrite } from "@/lib/wallet-access"

export const GET = withUser(GET_handler)

async function GET_handler(userId: string) {
  try {
    const transfers = await prisma.transfer.findMany({
      where: { userId },
      orderBy: { date: "desc" },
      take: 100,
      include: {
        fromWallet: { select: { name: true } },
        toWallet: { select: { name: true } },
      },
    })

    return NextResponse.json({
      data: transfers.map((t) => ({
        id: t.id,
        fromWalletId: t.fromWalletId,
        fromWalletName: t.fromWallet.name,
        toWalletId: t.toWalletId,
        toWalletName: t.toWallet.name,
        amount: t.amount,
        fee: t.fee,
        date: t.date.toISOString(),
        notes: t.notes,
      })),
    })
  } catch (error) {
    console.error("List transfers error:", error)
    return NextResponse.json({ error: "Failed to load transfers" }, { status: 500 })
  }
}

export const POST = withUser(POST_handler)

async function POST_handler(userId: string, req: Request) {
  const limiter = await rateLimit(`transfers:${userId}`, { limit: 30, windowMs: 60_000 })
  if (!limiter.allowed) {
    return NextResponse.json({ error: "Too many requests. Please slow down." }, { status: 429 })
  }

  try {
    const replayed = await shortCircuitIdempotent(req, userId)
    if (replayed) return replayed

    const parsed = await safeParseBody(req, createTransferSchema)
    if ("error" in parsed) return parsed.error

    const { fromWalletId, toWalletId, amount, fee: rawFee, date, notes } = parsed.data
    const fee = rawFee ?? 0

    if (fromWalletId === toWalletId) {
      return NextResponse.json(
        { error: "Source and destination wallets must be different" },
        { status: 400 },
      )
    }

    const fromCheck = await checkWalletForWrite(userId, fromWalletId)
    if (!fromCheck.ok) {
      return NextResponse.json({ error: fromCheck.error }, { status: fromCheck.status })
    }
    const toCheck = await checkWalletForWrite(userId, toWalletId)
    if (!toCheck.ok) {
      return NextResponse.json({ error: toCheck.error }, { status: toCheck.status })
    }

    const transferDate = date ? new Date(date) : new Date()

    const transfer = await prisma.$transaction(async (tx) => {
      const created = await tx.transfer.create({
        data: {
          fromWalletId,
          toWalletId,
          amount,
          fee,
          date: transferDate,
          notes: notes ?? null,
          userId,
        },
      })

      if (fee > 0) {
        await tx.transaction.create({
          data: {
            type: "EXPENSE",
            category: "ADMIN_FEE",
            amount: fee,
            description: "Admin fee for transfer",
            date: transferDate,
            userId,
            walletId: fromWalletId,
            transferId: created.id,
          },
        })
      }

      return created
    })

    await recordIdempotencyKey(req, userId)

    return NextResponse.json(
      {
        id: transfer.id,
        fromWalletId: transfer.fromWalletId,
        toWalletId: transfer.toWalletId,
        amount: transfer.amount,
        fee: transfer.fee,
        date: transfer.date.toISOString(),
        notes: transfer.notes,
      },
      { status: 201 },
    )
  } catch (error) {
    console.error("Create transfer error:", error)
    return NextResponse.json({ error: "Failed to create transfer" }, { status: 500 })
  }
}
