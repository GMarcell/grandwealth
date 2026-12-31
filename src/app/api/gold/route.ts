import { NextResponse } from "next/server"
import { withProUser } from "@/lib/api-handler"
import { prisma } from "@/lib/prisma"
import { createGoldSchema, safeParseBody } from "@/lib/validation"
import { rateLimit, getRateLimitKey } from "@/lib/rate-limit"
import { computeGoldPortfolio, validateGoldChange } from "@/lib/gold"
import { shortCircuitIdempotent, recordIdempotencyKey } from "@/lib/idempotency"
import { parsePagination, paginatedResponse } from "@/lib/utils"
import { checkWalletForWrite } from "@/lib/wallet-access"
import {
  goldTransactionCategory,
  goldTransactionDescription,
  goldTransactionType,
} from "@/lib/asset-transactions"
import type { Prisma } from "@prisma/client"

export const GET = withProUser(GET_handler)

async function GET_handler(userId: string, req: Request) {
  const limiter = await rateLimit(`gold-get:${getRateLimitKey(req, userId)}`, {
    limit: 60,
    windowMs: 60_000,
  })
  if (!limiter.allowed) {
    return NextResponse.json({ error: "Too many requests. Please slow down." }, { status: 429 })
  }

  const url = new URL(req.url)
  const searchQuery = url.searchParams.get("search")?.trim()
  const typeFilter = url.searchParams.get("type")?.trim()

  const where: Prisma.GoldDepositWhereInput = {
    userId: userId,
    ...(searchQuery ? { notes: { contains: searchQuery, mode: "insensitive" } } : {}),
    ...(typeFilter && (typeFilter === "BUY" || typeFilter === "SELL") ? { type: typeFilter } : {}),
  }

  const pagination = parsePagination(req.url, 25)

  if (!pagination) {
    // Legacy: return plain array when no pagination params
    const deposits = await prisma.goldDeposit.findMany({
      where,
      orderBy: { date: "desc" },
      include: {
        wallet: { select: { name: true } },
        transaction: { select: { id: true } },
      },
    })
    return NextResponse.json(
      deposits.map((d) => ({
        id: d.id,
        type: d.type,
        weightGram: d.weightGram,
        pricePerGram: d.pricePerGram,
        totalAmount: d.totalAmount,
        date: d.date.toISOString(),
        alreadyOwned: d.alreadyOwned,
        walletId: d.walletId,
        walletName: (d as { wallet?: { name: string } | null }).wallet?.name ?? null,
        notes: d.notes,
        linkedTransactionId:
          (d as { transaction?: { id: string } | null }).transaction?.id ?? null,
      })),
    )
  }

  const [deposits, total, allDeposits] = await Promise.all([
    prisma.goldDeposit.findMany({
      where,
      orderBy: { date: "desc" },
      skip: (pagination.page - 1) * pagination.pageSize,
      take: pagination.pageSize,
      include: {
        wallet: { select: { name: true } },
        transaction: { select: { id: true } },
      },
    }),
    prisma.goldDeposit.count({ where }),
    prisma.goldDeposit.findMany({
      // Summary cards reflect the FULL portfolio — never the search/type
      // filters, which only shape the list above.
      where: { userId: userId },
      select: { type: true, weightGram: true, totalAmount: true },
    }),
  ])

  // Compute aggregate summaries from ALL records (not just current page)
  // using the shared gold accounting helper so BUY/SELL cost-basis handling is
  // identical to the dashboard and AI analysis.
  const { totalWeight, totalInvested } = computeGoldPortfolio(allDeposits)

  const mapped = deposits.map((d) => ({
    id: d.id,
    type: d.type,
    weightGram: d.weightGram,
    pricePerGram: d.pricePerGram,
    totalAmount: d.totalAmount,
    date: d.date.toISOString(),
    alreadyOwned: d.alreadyOwned,
    walletId: d.walletId,
    walletName: (d as { wallet?: { name: string } | null }).wallet?.name ?? null,
    notes: d.notes,
    linkedTransactionId: (d as { transaction?: { id: string } | null }).transaction?.id ?? null,
  }))

  return NextResponse.json({
    ...paginatedResponse(mapped, total, pagination),
    summary: {
      totalWeight: Math.round(totalWeight * 100) / 100,
      totalInvested: Math.round(totalInvested * 100) / 100,
    },
  })
}

export const POST = withProUser(POST_handler)

async function POST_handler(userId: string, req: Request) {
  const limiter = await rateLimit(`gold:${userId}`, {
    limit: 20,
    windowMs: 60_000,
  })
  if (!limiter.allowed) {
    return NextResponse.json({ error: "Too many requests. Please slow down." }, { status: 429 })
  }

  try {
    // Replayed offline write: the original already applied, so skip the create.
    const replayed = await shortCircuitIdempotent(req, userId)
    if (replayed) return replayed

    const parsed = await safeParseBody(req, createGoldSchema)
    if ("error" in parsed) return parsed.error

    const { type, weightGram, pricePerGram, totalAmount, date, alreadyOwned, walletId, notes } =
      parsed.data

    let resolvedWalletId: string | null = null
    if (!(alreadyOwned ?? false)) {
      if (!walletId) {
        return NextResponse.json({ error: "Wallet is required" }, { status: 400 })
      }
      const walletCheck = await checkWalletForWrite(userId, walletId)
      if (!walletCheck.ok) {
        return NextResponse.json({ error: walletCheck.error }, { status: walletCheck.status })
      }
      resolvedWalletId = walletId
    }

    // Reject sells that would exceed the gold the user currently holds.
    if (type === "SELL") {
      const held = await prisma.goldDeposit.findMany({
        where: { userId: userId },
        select: { type: true, weightGram: true, totalAmount: true },
      })
      const validation = validateGoldChange(held, [
        ...held,
        { type, weightGram, totalAmount: totalAmount ?? weightGram * pricePerGram },
      ])
      if (!validation.allowed) {
        return NextResponse.json(
          {
            error: `Cannot sell ${weightGram} g: you only hold ${validation.heldWeight} g of gold`,
          },
          { status: 400 },
        )
      }
    }

    const createData = {
      type,
      weightGram,
      pricePerGram,
      totalAmount: totalAmount ?? weightGram * pricePerGram,
      date: date ? new Date(date) : new Date(),
      alreadyOwned: alreadyOwned ?? false,
      walletId: resolvedWalletId,
      notes: notes ?? null,
      userId: userId,
      syncTransaction: true,
    }

    const deposit = await prisma.$transaction(async (tx) => {
      const created = await tx.goldDeposit.create({ data: createData })
      if (!created.alreadyOwned && created.walletId) {
        await tx.transaction.create({
          data: {
            type: goldTransactionType(created.type),
            category: goldTransactionCategory(created.type),
            amount: created.totalAmount,
            description: goldTransactionDescription(created.type, created.weightGram, created.notes),
            date: created.date,
            userId,
            walletId: created.walletId,
            goldDepositId: created.id,
          },
        })
      }
      return created
    })

    await recordIdempotencyKey(req, userId)

    return NextResponse.json(
      {
        id: deposit.id,
        type: deposit.type,
        weightGram: deposit.weightGram,
        pricePerGram: deposit.pricePerGram,
        totalAmount: deposit.totalAmount,
        date: deposit.date.toISOString(),
        alreadyOwned: deposit.alreadyOwned,
        walletId: deposit.walletId,
        notes: deposit.notes,
        linkedTransactionId: null,
      },
      { status: 201 },
    )
  } catch (error) {
    console.error("Create gold deposit error:", error)
    return NextResponse.json({ error: "Failed to create gold record" }, { status: 500 })
  }
}
