import { NextResponse } from "next/server"
import { withUser } from "@/lib/api-handler"
import { prisma } from "@/lib/prisma"
import { createTransactionSchema, safeParseBody } from "@/lib/validation"
import { rateLimit, getRateLimitKey } from "@/lib/rate-limit"
import { parsePagination, paginatedResponse } from "@/lib/utils"
import { getBudgetMonthRangeInclusive } from "@/lib/budget-months"
import { getBudgetMonthKey } from "@/lib/budget-months"
import { computeMonthlyBalanceChain } from "@/lib/monthly-balance"
import { isValidRuleType } from "@/lib/rule-type"
import { shortCircuitIdempotent, recordIdempotencyKey } from "@/lib/idempotency"
import { checkWalletForWrite } from "@/lib/wallet-access"
import { linkedAssetKind } from "@/lib/asset-transactions"
import type { Prisma } from "@prisma/client"

export const GET = withUser(GET_handler)

async function GET_handler(userId: string, req: Request) {
  const limiter = await rateLimit(`transactions-get:${getRateLimitKey(req, userId)}`, {
    limit: 60,
    windowMs: 60_000,
  })
  if (!limiter.allowed) {
    return NextResponse.json({ error: "Too many requests. Please slow down." }, { status: 429 })
  }

  const url = new URL(req.url)
  const searchQuery = url.searchParams.get("search")?.trim()
  const typeFilter = url.searchParams.get("type")?.trim()
  const monthFilter = url.searchParams.get("month")?.trim()
  const ruleFilter = url.searchParams.get("rule")?.trim()
  const wantsCategorySummary = url.searchParams.get("summaryByCategory") === "1"

  const where: Prisma.TransactionWhereInput = {
    userId: userId,
    ...(searchQuery ? { description: { contains: searchQuery, mode: "insensitive" } } : {}),
    ...(typeFilter && (typeFilter === "INCOME" || typeFilter === "EXPENSE")
      ? { type: typeFilter }
      : {}),
  }

  // Month filter uses the user's budget-month boundaries so it lines up with
  // budgets, the dashboard, and the analysis pages.
  const needsMonthWindow = !!monthFilter && monthFilter !== "ALL"

  // One lookup serves both the month window and the carry-over chain below;
  // this request used to read the same user row twice.
  const budgetSettings = needsMonthWindow
    ? await prisma.user.findUnique({
        where: { id: userId },
        select: { budgetStartDay: true, carryDeficitEnabled: true },
      })
    : null
  const startDay = budgetSettings?.budgetStartDay ?? 1

  if (needsMonthWindow && monthFilter) {
    const { start, end } = getBudgetMonthRangeInclusive(monthFilter, startDay)
    where.date = { gte: start, lte: end }
  }

  // Rule filter resolves category names to their 50/30/20 classification.
  // Categories without a rule type (and any uncategorized name) count as OTHER.
  if (ruleFilter && ruleFilter !== "ALL") {
    const categories = await prisma.category.findMany({
      where: { userId: userId },
      select: { name: true, ruleType: true },
    })
    const classifiedNames = categories.filter((c) => isValidRuleType(c.ruleType)).map((c) => c.name)

    if (ruleFilter === "OTHER") {
      where.category = { notIn: classifiedNames }
    } else if (isValidRuleType(ruleFilter)) {
      where.category = {
        in: categories.filter((c) => c.ruleType === ruleFilter).map((c) => c.name),
      }
    }
  }

  // A request without pagination params gets the first page. The old
  // unpaginated branch returned the user's whole history, so the payload grew
  // with the account — and no caller needs all of it at once.
  const pagination = parsePagination(req.url) ?? { page: 1, pageSize: 50 }

  const [transactions, total, summaryRows, categoryRows] = await Promise.all([
    prisma.transaction.findMany({
      where,
      orderBy: { date: "desc" },
      skip: (pagination.page - 1) * pagination.pageSize,
      take: pagination.pageSize,
      include: { wallet: { select: { name: true } } },
    }),
    prisma.transaction.count({ where }),
    // Totals span the whole filtered set, not just the current page.
    prisma.transaction.groupBy({
      by: ["type"],
      where,
      _sum: { amount: true },
    }),
    // Optional per-category spend (e.g. full-month budget alerts) that also
    // spans the whole filtered set rather than the current page.
    wantsCategorySummary
      ? prisma.transaction.groupBy({
          by: ["category"],
          where,
          _sum: { amount: true },
        })
      : Promise.resolve([] as Array<{ category: string; _sum: { amount: number | null } }>),
  ])

  const mapped = transactions.map((tx) => ({
    id: tx.id,
    type: tx.type,
    category: tx.category,
    amount: tx.amount,
    description: tx.description,
    notes: tx.notes,
    date: tx.date.toISOString(),
    walletId: tx.walletId,
    walletName: (tx as { wallet?: { name: string } }).wallet?.name ?? null,
    transferId: tx.transferId ?? null,
    dividendId: tx.dividendId ?? null,
    goldDepositId: tx.goldDepositId ?? null,
    stockId: tx.stockId ?? null,
    stockSaleId: tx.stockSaleId ?? null,
    linkedAsset: linkedAssetKind(tx),
  }))

  const summary = {
    totalIncome: summaryRows.find((row) => row.type === "INCOME")?._sum.amount ?? 0,
    totalExpenses: summaryRows.find((row) => row.type === "EXPENSE")?._sum.amount ?? 0,
    ...(wantsCategorySummary
      ? {
          byCategory: Object.fromEntries(
            categoryRows.map((row) => [row.category, row._sum.amount ?? 0]),
          ),
        }
      : {}),
  }

  // The transaction totals above respect the active filters. Carry-over is
  // deliberately calculated from the complete budget-month history so search,
  // type, and category filters cannot hide a deficit owed from the previous
  // month.
  let carryOver = { carryIn: 0, netCashflow: 0, carriedBalance: 0 }
  if (needsMonthWindow && monthFilter) {
    const { end } = getBudgetMonthRangeInclusive(monthFilter, startDay)
    const history = await prisma.transaction.findMany({
      where: { userId: userId, date: { lte: end } },
      select: { type: true, amount: true, date: true },
    })
    const byMonth = new Map<string, { income: number; expenses: number }>()
    for (const tx of history) {
      const key = getBudgetMonthKey(tx.date, startDay)
      const point = byMonth.get(key) ?? { income: 0, expenses: 0 }
      if (tx.type === "INCOME") point.income += tx.amount
      else point.expenses += tx.amount
      byMonth.set(key, point)
    }
    // Keep an empty selected month in the chain so the previous month's
    // deficit is still exposed as this month's carry-in.
    if (!byMonth.has(monthFilter)) {
      byMonth.set(monthFilter, { income: 0, expenses: 0 })
    }
    const points = [...byMonth.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, point]) => ({ month, ...point }))
    const selectedIndex = points.findIndex((point) => point.month === monthFilter)
    if (selectedIndex >= 0) {
      const chain = computeMonthlyBalanceChain(
        points.slice(0, selectedIndex + 1),
        0,
        budgetSettings?.carryDeficitEnabled ?? true,
      )
      const current = chain[chain.length - 1]
      carryOver = {
        carryIn: current.carryIn,
        netCashflow: current.balance,
        carriedBalance: current.balance,
      }
    }
  }

  return NextResponse.json({
    ...paginatedResponse(mapped, total, pagination),
    summary: { ...summary, carryOver },
  })
}

export const POST = withUser(POST_handler)

async function POST_handler(userId: string, req: Request) {
  // Rate limit: 30 transactions per minute per user
  const limiter = await rateLimit(`transactions:${userId}`, {
    limit: 30,
    windowMs: 60_000,
  })
  if (!limiter.allowed) {
    return NextResponse.json({ error: "Too many requests. Please slow down." }, { status: 429 })
  }

  try {
    // Replayed offline write: the original already applied, so skip the create.
    const replayed = await shortCircuitIdempotent(req, userId)
    if (replayed) return replayed

    const parsed = await safeParseBody(req, createTransactionSchema)
    if ("error" in parsed) return parsed.error

    const { type, category, amount, description, date, walletId } = parsed.data

    const walletCheck = await checkWalletForWrite(userId, walletId)
    if (!walletCheck.ok) {
      return NextResponse.json({ error: walletCheck.error }, { status: walletCheck.status })
    }

    const transaction = await prisma.transaction.create({
      data: {
        type,
        category,
        amount,
        description,
        date: date ? new Date(date) : new Date(),
        userId: userId,
        walletId,
      },
    })

    await recordIdempotencyKey(req, userId)

    return NextResponse.json(
      {
        id: transaction.id,
        type: transaction.type,
        category: transaction.category,
        amount: transaction.amount,
        description: transaction.description,
        date: transaction.date.toISOString(),
        walletId: transaction.walletId,
      },
      { status: 201 },
    )
  } catch (error) {
    console.error("Create transaction error:", error)
    return NextResponse.json({ error: "Failed to create transaction" }, { status: 500 })
  }
}
