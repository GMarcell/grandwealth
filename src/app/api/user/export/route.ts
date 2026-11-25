import { NextResponse } from "next/server"
import { withUser } from "@/lib/api-handler"
import { prisma } from "@/lib/prisma"
import { rateLimit } from "@/lib/rate-limit"

/**
 * GET /api/user/export
 *
 * Downloads the authenticated user's complete financial data as one JSON file
 * — a portable backup they can keep or use to migrate elsewhere.
 *
 * Deliberately excludes authentication internals (sessions, accounts,
 * verification tokens), idempotency keys, sent-alert bookkeeping, password
 * hashes, and widget token hashes. Widget tokens are represented only by their
 * non-secret label/prefix so the backup is never a credential leak.
 */
export const GET = withUser(GET_handler)

async function GET_handler(userId: string) {
  const limiter = await rateLimit(`export-account:${userId}`, {
    limit: 5,
    windowMs: 10 * 60_000,
  })
  if (!limiter.allowed) {
    return NextResponse.json(
      { error: "Too many export requests. Please try again later." },
      {
        status: 429,
        headers: {
          "Retry-After": String(
            Math.ceil((limiter.resetTime - Date.now()) / 1000)
          ),
        },
      }
    )
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        plan: true,
        subscriptionStatus: true,
        currentPeriodEnd: true,
        isTrial: true,
        suspended: true,
        budgetStartDay: true,
        carryOverEnabled: true,
        carryDeficitEnabled: true,
        alertsEnabled: true,
        billReminderDays: true,
        budgetAlertThreshold: true,
        createdAt: true,
        updatedAt: true,
      },
    })

    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 })
    }

    const [
      transactions,
      categories,
      budgets,
      goldDeposits,
      stocks,
      bankSavings,
      loans,
      savingsGoals,
      recurringTransactions,
      monthlyAnalyses,
      aiUsages,
      trialRequests,
      widgetTokens,
    ] = await Promise.all([
      prisma.transaction.findMany({
        where: { userId },
        orderBy: { date: "asc" },
      }),
      prisma.category.findMany({
        where: { userId },
        orderBy: { createdAt: "asc" },
      }),
      prisma.budget.findMany({
        where: { userId },
        orderBy: { month: "asc" },
      }),
      prisma.goldDeposit.findMany({
        where: { userId },
        orderBy: { date: "asc" },
      }),
      prisma.stock.findMany({
        where: { userId },
        include: { dividends: { orderBy: { date: "asc" } } },
        orderBy: { date: "asc" },
      }),
      prisma.bankSaving.findMany({
        where: { userId },
        orderBy: { date: "asc" },
      }),
      prisma.loan.findMany({
        where: { userId },
        orderBy: { startDate: "asc" },
      }),
      prisma.savingsGoal.findMany({
        where: { userId },
        orderBy: { createdAt: "asc" },
      }),
      prisma.recurringTransaction.findMany({
        where: { userId },
        orderBy: { nextDate: "asc" },
      }),
      prisma.monthlyAnalysis.findMany({
        where: { userId },
        orderBy: { month: "asc" },
      }),
      prisma.aiUsage.findMany({
        where: { userId },
        orderBy: { monthKey: "asc" },
        select: { monthKey: true, createdAt: true },
      }),
      prisma.trialRequest.findMany({
        where: { userId },
        orderBy: { createdAt: "asc" },
        select: {
          status: true,
          message: true,
          decisionNote: true,
          decidedAt: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
      prisma.widgetToken.findMany({
        where: { userId },
        orderBy: { createdAt: "asc" },
        select: {
          prefix: true,
          label: true,
          lastUsedAt: true,
          createdAt: true,
        },
      }),
    ])

    const exportedAt = new Date()
    const backup = {
      app: "GrandWealth",
      formatVersion: 1,
      exportedAt: exportedAt.toISOString(),
      user,
      transactions,
      categories,
      budgets,
      goldDeposits,
      stocks,
      bankSavings,
      loans,
      savingsGoals,
      recurringTransactions,
      monthlyAnalyses,
      aiUsages,
      trialRequests,
      widgetTokens,
    }

    return new NextResponse(JSON.stringify(backup, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="grandwealth-backup-${exportedAt
          .toISOString()
          .slice(0, 10)}.json"`,
        "Cache-Control": "no-store",
      },
    })
  } catch (error) {
    console.error("Export account data error:", error)
    return NextResponse.json(
      { error: "Failed to export account data" },
      { status: 500 }
    )
  }
}
