import { NextResponse } from "next/server"
import { withUser } from "@/lib/api-handler"
import { prisma } from "@/lib/prisma"
import { reconcileWalletSchema, safeParseBody } from "@/lib/validation"
import { rateLimit } from "@/lib/rate-limit"
import { shortCircuitIdempotent, recordIdempotencyKey } from "@/lib/idempotency"
import { getWalletBalanceAsOf } from "@/lib/wallet-balance"
import { buildReconciliationPreview, balancesMatch } from "@/lib/wallet-reconciliation"
import {
  isFutureJakartaDate,
  jakartaDateKeyToStoredDate,
  parseJakartaDateKey,
} from "@/lib/jakarta-date"

async function getOwnedWallet(id: string, userId: string) {
  const wallet = await prisma.wallet.findUnique({ where: { id } })
  if (!wallet || wallet.userId !== userId) return null
  return wallet
}

export const GET = withUser(GET_handler)

async function GET_handler(
  userId: string,
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params

  try {
    const wallet = await getOwnedWallet(id, userId)
    if (!wallet) return NextResponse.json({ error: "Wallet not found" }, { status: 404 })
    if (wallet.archived) {
      return NextResponse.json({ error: "Archived wallets cannot be reconciled" }, { status: 400 })
    }

    const url = new URL(req.url)
    const date = url.searchParams.get("date") ?? ""
    const rawRealBalance = url.searchParams.get("realBalance")

    const range = parseJakartaDateKey(date)
    if (!range) {
      return NextResponse.json({ error: "Date must be a valid date in YYYY-MM-DD format" }, { status: 400 })
    }
    if (isFutureJakartaDate(date)) {
      return NextResponse.json({ error: "Date cannot be in the future" }, { status: 400 })
    }
    if (rawRealBalance === null || rawRealBalance.trim() === "") {
      return NextResponse.json({ error: "Real balance is required" }, { status: 400 })
    }
    const realBalance = Number(rawRealBalance)
    if (!Number.isFinite(realBalance)) {
      return NextResponse.json({ error: "Real balance must be a number" }, { status: 400 })
    }

    const recordedBalance = await getWalletBalanceAsOf(userId, wallet, range.cutoff)
    const preview = buildReconciliationPreview({
      recordedBalance,
      realBalance,
      archived: wallet.archived,
    })

    return NextResponse.json({
      walletId: wallet.id,
      walletName: wallet.name,
      date,
      ...preview,
    })
  } catch (error) {
    console.error("Reconcile wallet preview error:", error)
    return NextResponse.json({ error: "Failed to preview the balance" }, { status: 500 })
  }
}

export const POST = withUser(POST_handler)

async function POST_handler(
  userId: string,
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params

  const limiter = await rateLimit(`wallet-reconcile:${userId}`, { limit: 30, windowMs: 60_000 })
  if (!limiter.allowed) {
    return NextResponse.json({ error: "Too many requests. Please slow down." }, { status: 429 })
  }

  try {
    const replayed = await shortCircuitIdempotent(req, userId)
    if (replayed) return replayed

    const wallet = await getOwnedWallet(id, userId)
    if (!wallet) return NextResponse.json({ error: "Wallet not found" }, { status: 404 })
    if (wallet.archived) {
      return NextResponse.json({ error: "Archived wallets cannot be reconciled" }, { status: 400 })
    }

    const parsed = await safeParseBody(req, reconcileWalletSchema)
    if ("error" in parsed) return parsed.error

    const { realBalance, date, note, expectedRecordedBalance } = parsed.data
    const range = parseJakartaDateKey(date)
    if (!range) {
      return NextResponse.json({ error: "Invalid date" }, { status: 400 })
    }
    if (isFutureJakartaDate(date)) {
      return NextResponse.json({ error: "Date cannot be in the future" }, { status: 400 })
    }

    const recordedBalance = await getWalletBalanceAsOf(userId, wallet, range.cutoff)
    const preview = buildReconciliationPreview({
      recordedBalance,
      realBalance,
      archived: wallet.archived,
    })

    if (!preview.hasDifference) {
      return NextResponse.json(
        { error: "No adjustment is needed. The real balance matches the recorded balance." },
        { status: 400 },
      )
    }

    if (!balancesMatch(recordedBalance, expectedRecordedBalance)) {
      return NextResponse.json(
        { error: "The wallet balance changed. Preview the balance again before you confirm." },
        { status: 409 },
      )
    }

    const adjustment = await prisma.walletEntry.create({
      data: {
        walletId: wallet.id,
        amount: preview.difference,
        date: jakartaDateKeyToStoredDate(date),
        kind: "RECONCILIATION",
        recordedBalance,
        realBalance,
        note: note || null,
      },
    })

    const currentBalance = await getWalletBalanceAsOf(userId, wallet)
    await recordIdempotencyKey(req, userId)

    return NextResponse.json(
      {
        adjustment: {
          id: adjustment.id,
          walletId: adjustment.walletId,
          amount: adjustment.amount,
          date: adjustment.date.toISOString(),
          kind: adjustment.kind,
          recordedBalance: adjustment.recordedBalance,
          realBalance: adjustment.realBalance,
          note: adjustment.note,
          createdAt: adjustment.createdAt.toISOString(),
        },
        recordedBalance,
        realBalance,
        difference: preview.difference,
        balance: currentBalance,
      },
      { status: 201 },
    )
  } catch (error) {
    console.error("Reconcile wallet error:", error)
    return NextResponse.json({ error: "Failed to reconcile wallet" }, { status: 500 })
  }
}

