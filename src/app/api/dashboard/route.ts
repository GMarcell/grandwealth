import { NextResponse } from "next/server"
import { withUser } from "@/lib/api-handler"
import { prisma } from "@/lib/prisma"
import {
  generateBudgetMonths,
  getBudgetMonthKey,
  getBudgetMonthLabel,
  getBudgetMonthRangeInclusive,
  getLastCompletedBudgetMonthKey,
} from "@/lib/budget-months"
import { buildSpentByMonthCategory, computeCarryOverChain } from "@/lib/budget-carry-over"
import { computeMonthlyBalanceChain } from "@/lib/monthly-balance"
import { computeGoldPortfolio } from "@/lib/gold"
import { computeStockPortfolio } from "@/lib/stocks"
import { computeWalletBalances, computeCashOnHand } from "@/lib/wallets"
import { fetchGoldPriceIdr } from "@/lib/prices"

export const GET = withUser(GET_handler)

async function GET_handler(userId: string) {
  try {
    // Get user's budget start day setting
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        budgetStartDay: true,
        carryOverEnabled: true,
        carryDeficitEnabled: true,
      },
    })
    const startDay = user?.budgetStartDay ?? 1
    const carryOverEnabled = user?.carryOverEnabled ?? true
    // Whether a month's deficit (expenses > income) carries into the next
    // month's balance. When false, only surpluses carry — each month starts
    // fresh after a deficit.
    const carryDeficitEnabled = user?.carryDeficitEnabled ?? true

    const currentMonthKey = getBudgetMonthKey(new Date(), startDay)
    // The dashboard must never surface an analysis for the budget month that
    // is still in progress. A report may exist for it if it was generated
    // before the completion guard was added or by a manual/older job.
    const lastCompletedMonthKey = getLastCompletedBudgetMonthKey(startDay)
    const { start: monthStart, end: monthEnd } = getBudgetMonthRangeInclusive(
      currentMonthKey,
      startDay,
    )

    // Budget months for the carry-over chain, oldest → newest, ending at the
    // current budget month. Carry-over compounds across this whole window.
    const chainMonths = [...generateBudgetMonths(13, startDay)].reverse()

    // Both the fetch window and the "all-time" cutoff follow the budget-month
    // cycle so they line up exactly with /api/net-worth, the budgets page, and
    // the reports — a mid-month start day (e.g. the 15th) must not be split on
    // calendar-month boundaries here.
    //   - fetch from the START of the oldest budget month in the chain
    //   - cap "all-time" cash at the END (last day) of the current budget month,
    //     which is how net-worth caps its latest cash point
    const windowStart = getBudgetMonthRangeInclusive(chainMonths[0], startDay).start
    const endOfCurrentBudgetMonth = monthEnd

    const [
      transactions,
      allTimeCashByType,
      allTimeTransactions,
      goldDeposits,
      stocks,
      stockSales,
      wallets,
      transfers,
      allBudgets,
      latestAnalysis,
      categories,
      bankSavings,
      loans,
    ] = await Promise.all([
      // Fetch the full 13-month window — do NOT cap with `take`. Capping meant
      // totals, the monthly chart, budget spend, and the 50/30/20 breakdown
      // were derived from only the latest 50 transactions, silently under- (or
      // over-) counting for users with more than 50 transactions in range.
      prisma.transaction.findMany({
        where: {
          userId,
          date: { gte: windowStart },
        },
        orderBy: { date: "desc" },
        select: {
          id: true,
          type: true,
          category: true,
          amount: true,
          description: true,
          date: true,
          walletId: true,
          wallet: { select: { name: true } },
        },
      }),
      // All-time income/expense sums (single cheap DB aggregate). Feeds
      // allTimeNetCashflow, the starting point for the hero's cash balance.
      prisma.transaction.groupBy({
        by: ["type"],
        where: {
          userId,
          date: { lte: endOfCurrentBudgetMonth },
        },
        _sum: { amount: true },
      }),
      prisma.transaction.findMany({
        where: { userId },
        select: { walletId: true, type: true, amount: true },
      }),
      prisma.goldDeposit.findMany({
        where: { userId },
        select: {
          type: true,
          weightGram: true,
          totalAmount: true,
          date: true,
          alreadyOwned: true,
          walletId: true,
        },
      }),
      prisma.stock.findMany({
        where: { userId },
        select: {
          symbol: true,
          name: true,
          quantity: true,
          currentPrice: true,
          buyPrice: true,
          date: true,
          alreadyOwned: true,
          walletId: true,
        },
      }),
      prisma.stockSale.findMany({
        where: { userId },
        select: { symbol: true, name: true, lots: true, pricePerLot: true, date: true, walletId: true },
      }),
      prisma.wallet.findMany({
        where: { userId },
        select: { id: true, type: true, openingBalance: true, archived: true },
      }),
      prisma.transfer.findMany({
        where: { userId },
        select: { fromWalletId: true, toWalletId: true, amount: true, fee: true, date: true },
      }),
      // All budgets across the carry-over chain (the last 13 budget months)
      // so rollover can compound month over month.
      prisma.budget.findMany({
        where: { userId, month: { in: chainMonths } },
        select: { month: true, categoryName: true, amount: true, rolloverCap: true },
      }),
      prisma.monthlyAnalysis.findFirst({
        where: { userId, month: { lte: lastCompletedMonthKey } },
        orderBy: { month: "desc" },
        select: {
          id: true,
          month: true,
          summary: true,
          totalIncome: true,
          totalExpenses: true,
          netSavings: true,
          savingsRate: true,
          overBudgetCount: true,
          createdAt: true,
        },
      }),
      prisma.category.findMany({
        where: { userId, ruleType: { not: null } },
        select: { name: true, ruleType: true },
      }),
      prisma.bankSaving.findMany({
        where: { userId },
        select: { type: true, amount: true, accountName: true, date: true, alreadyOwned: true },
      }),
      prisma.loan.findMany({
        where: { userId },
        select: { remainingBalance: true },
      }),
    ])

    const budgets = allBudgets.filter((b) => b.month === currentMonthKey)

    // Calculate totals (full window — see the transaction query above)
    const totalIncome = transactions
      .filter((t) => t.type === "INCOME")
      .reduce((sum, t) => sum + t.amount, 0)

    const totalExpenses = transactions
      .filter((t) => t.type === "EXPENSE")
      .reduce((sum, t) => sum + t.amount, 0)

    const netCashflow = totalIncome - totalExpenses

    // All-time net cash flow over the user's full transaction history (not just
    // the 13-month window shown in the chart). Used for the Cash stat card and
    // the carried balance, NOT for Total Net Wealth (cash is excluded there).
    const incomeSum = allTimeCashByType.find((t) => t.type === "INCOME")?._sum.amount ?? 0
    const expenseSum = allTimeCashByType.find((t) => t.type === "EXPENSE")?._sum.amount ?? 0
    const allTimeNetCashflow = incomeSum - expenseSum

    // Gold calculations — shared accounting helper (BUY adds weight + cost,
    // SELL removes weight + average-cost share) so gold figures never diverge
    // from the gold page, net-worth history, or AI analysis.
    const { totalWeight: totalGoldWeight, totalInvested: totalGoldInvested } =
      computeGoldPortfolio(goldDeposits)

    // Mark gold to the current market price when the user holds any — the same
    // definition /api/net-worth uses — so the dashboard's gold value (and
    // therefore total net wealth) matches the net-worth chart on the same page.
    // Falls back to the cost basis when the market fetch fails.
    let goldPricePerGram: number | null = null
    if (totalGoldWeight > 0) {
      try {
        // Reuse a recent quote: a page load must not wait on two Yahoo calls.
        const live = await fetchGoldPriceIdr({ maxAgeMs: 5 * 60 * 1000 })
        goldPricePerGram = live.pricePerGramIdr
      } catch (error) {
        console.warn("Could not fetch gold price for dashboard; using cost basis", error)
      }
    }
    const totalGoldValue =
      goldPricePerGram != null ? totalGoldWeight * goldPricePerGram : totalGoldInvested

    // Stock valuation uses remaining lots and average cost across buys and sells.
    const stockPortfolio = computeStockPortfolio(stocks, stockSales)
    const totalStockValue = stockPortfolio.totalMarketValue

    // Bank savings calculations
    let totalSavingsDeposits = 0
    let totalSavingsWithdrawals = 0
    for (const s of bankSavings) {
      if (s.type === "DEPOSIT") totalSavingsDeposits += s.amount
      else totalSavingsWithdrawals += s.amount
    }
    const totalSavingsValue = totalSavingsDeposits - totalSavingsWithdrawals

    // Wallet balances are calculated from records. Cash on Hand is physical
    // cash wallets only; all wallets count toward net worth.
    const walletBalanceInput = {
      wallets,
      transactions: allTimeTransactions,
      goldDeposits,
      stocks,
      stockSales,
      transfers,
    }
    const walletBalances = computeWalletBalances(walletBalanceInput)
    const totalWallets = [...walletBalances.values()].reduce((sum, v) => sum + v, 0)
    const cashBalance = computeCashOnHand(walletBalanceInput)

    // Loan / debt calculations
    const totalDebt = loans.reduce((sum, l) => sum + l.remainingBalance, 0)

    // Monthly aggregation for chart — bucketed by BUDGET month so a transaction
    // dated 28-31 Aug lands in the "Sep" budget month (28 Aug – 27 Sep) rather
    // than showing up under August while every other surface calls it September.
    const monthlyMap = new Map<string, { income: number; expenses: number }>()
    for (const tx of transactions) {
      const key = getBudgetMonthKey(new Date(tx.date), startDay)
      const existing = monthlyMap.get(key) || { income: 0, expenses: 0 }
      if (tx.type === "INCOME") {
        existing.income += tx.amount
      } else {
        existing.expenses += tx.amount
      }
      monthlyMap.set(key, existing)
    }

    const monthlyPoints = Array.from(monthlyMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, data]) => ({
        month: getBudgetMonthLabel(month, startDay),
        income: data.income,
        expenses: data.expenses,
      }))

    // Overall month-over-month balance carry-over. Seed with the balance the
    // user held before the displayed window (all-time net cash flow minus the
    // window's own net) so each month's `balance` is the real carried balance.
    // A month where expenses exceed income carries a negative balance — a
    // deficit — into the next month, just like a surplus carries forward.
    const monthlyData = computeMonthlyBalanceChain(
      monthlyPoints,
      allTimeNetCashflow - netCashflow,
      carryDeficitEnabled,
    )
    // With deficit carry-off the last month's reported balance may be a local
    // negative that is NOT carried forward, so the "carried into the next
    // month" figure floors at 0 (a deficit that isn't carried is not owed to
    // anyone). Deficits still show on the chart via monthlyData[].net/balance.
    const lastBalance =
      monthlyData.length > 0 ? monthlyData[monthlyData.length - 1].balance : allTimeNetCashflow
    const carriedBalance = carryDeficitEnabled ? lastBalance : Math.max(0, lastBalance)

    // Compounded carry-over across the whole chain. The global switch gates it
    // for every category; a per-budget cap still applies when set. Carry-over
    // is purely a budgeting figure — it is never added as income or a
    // transaction, so net wealth (assets − debt) is unaffected.
    const carryOverChain = computeCarryOverChain({
      months: chainMonths,
      budgets: allBudgets,
      spentByMonthCategory: buildSpentByMonthCategory(transactions, startDay),
      carryOverEnabled,
    })
    const currentEntries = carryOverChain.get(currentMonthKey)

    const totalBudgetAmount = budgets.reduce((sum, b) => sum + b.amount, 0)
    const totalRollover = budgets.reduce(
      (sum, b) => sum + (currentEntries?.get(b.categoryName)?.rollover ?? 0),
      0,
    )

    const budgetWithEffective = budgets.map((b) => {
      const entry = currentEntries?.get(b.categoryName)
      const rollover = entry?.rollover ?? 0
      const effectiveAmount = entry?.effectiveAmount ?? b.amount
      const spent = entry?.spent ?? 0
      return { ...b, rollover, effectiveAmount, spent }
    })

    const totalBudgetSpent = budgetWithEffective
      .filter((b) => b.spent > 0)
      .reduce((sum, b) => sum + b.spent, 0)

    const totalEffectiveBudget = budgetWithEffective.reduce((sum, b) => sum + b.effectiveAmount, 0)
    const totalRemaining = totalEffectiveBudget - totalBudgetSpent

    const overBudgetEntries = budgetWithEffective
      .filter((e) => e.spent > e.effectiveAmount)
      .map((e) => ({
        categoryName: e.categoryName,
        overspent: e.spent - e.effectiveAmount,
        percentUsed: Math.round((e.spent / e.effectiveAmount) * 100),
      }))

    const nearLimitEntries = budgetWithEffective
      .filter(
        (e) =>
          e.spent <= e.effectiveAmount &&
          e.effectiveAmount > 0 &&
          e.spent / e.effectiveAmount >= 0.8,
      )
      .map((e) => ({
        categoryName: e.categoryName,
        remaining: e.effectiveAmount - e.spent,
        percentUsed: Math.round((e.spent / e.effectiveAmount) * 100),
      }))

    const budgetSummary = {
      totalBudgeted: totalBudgetAmount,
      totalEffective: totalEffectiveBudget,
      totalRollover,
      totalSpent: totalBudgetSpent,
      remaining: totalRemaining,
      budgetCount: budgets.length,
      overBudget: overBudgetEntries.length,
      overBudgetEntries,
      nearLimitEntries,
    }

    // ── 50/30/20 Budget Rule Breakdown ──
    // Map category names to their rule types
    const ruleTypeMap = new Map(categories.map((c) => [c.name, c.ruleType]))

    // Get current month transactions for 50/30/20
    const currentMonthTransactions = transactions.filter((tx) => {
      const d = new Date(tx.date)
      return d >= monthStart && d <= monthEnd
    })

    const currentMonthIncome = currentMonthTransactions
      .filter((tx) => tx.type === "INCOME")
      .reduce((sum, tx) => sum + tx.amount, 0)

    const currentMonthExpenses = currentMonthTransactions.filter((tx) => tx.type === "EXPENSE")

    const totalIncomeForRule = currentMonthIncome || totalIncome

    let needsTotal = 0
    let wantsTotal = 0
    let savingsTotal = 0
    let uncategorizedTotal = 0

    for (const tx of currentMonthExpenses) {
      const ruleType = ruleTypeMap.get(tx.category)
      if (ruleType === "NEED") needsTotal += tx.amount
      else if (ruleType === "WANT") wantsTotal += tx.amount
      else if (ruleType === "SAVINGS") savingsTotal += tx.amount
      else uncategorizedTotal += tx.amount
    }

    // Also count savings from income transactions with SAVINGS rule type
    for (const tx of currentMonthTransactions.filter((tx) => tx.type === "INCOME")) {
      const ruleType = ruleTypeMap.get(tx.category)
      if (ruleType === "SAVINGS") savingsTotal += tx.amount
    }

    const targetNeeds = totalIncomeForRule * 0.5
    const targetWants = totalIncomeForRule * 0.3
    const targetSavings = totalIncomeForRule * 0.2

    const budget5050Data =
      totalIncomeForRule > 0
        ? {
            totalIncome: totalIncomeForRule,
            needs: {
              total: needsTotal,
              target: targetNeeds,
              percent: (needsTotal / totalIncomeForRule) * 100,
            },
            wants: {
              total: wantsTotal,
              target: targetWants,
              percent: (wantsTotal / totalIncomeForRule) * 100,
            },
            savings: {
              total: savingsTotal,
              target: targetSavings,
              percent: (savingsTotal / totalIncomeForRule) * 100,
            },
            uncategorized: {
              total: uncategorizedTotal,
              percent: (uncategorizedTotal / totalIncomeForRule) * 100,
            },
            categorizedCount: categories.length,
            isHealthy:
              needsTotal <= targetNeeds &&
              wantsTotal <= targetWants &&
              savingsTotal >= targetSavings,
          }
        : null

    // Recent transactions
    const recentTransactions = transactions.slice(0, 5).map((tx) => ({
      id: tx.id,
      type: tx.type,
      category: tx.category,
      amount: tx.amount,
      description: tx.description,
      date: tx.date.toISOString(),
      walletId: tx.walletId,
      walletName: (tx as { wallet?: { name: string } }).wallet?.name ?? null,
    }))

    return NextResponse.json({
      totalIncome,
      totalExpenses,
      netCashflow,
      cashBalance,
      allTimeNetCashflow,
      carriedBalance,
      totalGoldValue,
      totalGoldWeight,
      totalStockValue,
      stockCount: stockPortfolio.holdings.length,
      totalWallets,
      // Net worth = wallets + gold + stocks + savings − debt. Savings remain
      // until they are removed in the next change.
      totalWealth: totalWallets + totalGoldValue + totalStockValue + totalSavingsValue - totalDebt,
      totalDebt,
      loanCount: loans.length,
      totalSavings: totalSavingsValue,
      savingsAccountCount:
        bankSavings.length > 0 ? new Set(bankSavings.map((s) => s.accountName)).size : 0,
      recentTransactions,
      monthlyData,
      budgetSummary,
      latestAnalysis: latestAnalysis
        ? {
            id: latestAnalysis.id,
            month: latestAnalysis.month,
            monthLabel: getBudgetMonthLabel(latestAnalysis.month, startDay),
            summary: latestAnalysis.summary,
            totalIncome: latestAnalysis.totalIncome,
            totalExpenses: latestAnalysis.totalExpenses,
            netSavings: latestAnalysis.netSavings,
            savingsRate: latestAnalysis.savingsRate,
            overBudgetCount: latestAnalysis.overBudgetCount,
            createdAt: latestAnalysis.createdAt.toISOString(),
          }
        : null,
      budget5050: budget5050Data,
    })
  } catch (error) {
    console.error("Dashboard error:", error)
    return NextResponse.json({ error: "Failed to load dashboard data" }, { status: 500 })
  }
}
