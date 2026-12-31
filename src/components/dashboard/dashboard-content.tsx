"use client"

import { useQuery } from "@tanstack/react-query"
import { useMemo } from "react"
import {
  Plus,
  TrendingUp,
  TrendingDown,
  ArrowLeftRight,
  CircleDollarSign,
  Scale,
  Wallet,
  RefreshCw,
  Landmark,
  PiggyBank,
  AlertTriangle,
  CheckCircle2,
  Brain,
  Sparkles,
  Percent,
  Home,
} from "lucide-react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Badge } from "@/components/ui/badge"
import { ThemeToggle } from "@/components/theme-toggle"
import { formatCompactIDR, formatIDR } from "@/lib/utils"
import { ForecastCard } from "@/components/dashboard/forecast-card"
import { OnboardingCard } from "@/components/dashboard/onboarding-card"
import { WalletsSummary } from "@/components/dashboard/wallets-summary"
import dynamic from "next/dynamic"
import Link from "next/link"

// Dynamic import recharts (heavy charting library)
const MonthlyCashFlowChart = dynamic(
  () => import("@/components/charts/dashboard-charts").then((m) => m.MonthlyCashFlowChart),
  {
    ssr: false,
    loading: () => <div className="h-72 animate-pulse rounded-lg bg-muted/40" />,
  },
)

const WealthBreakdownChart = dynamic(
  () => import("@/components/charts/dashboard-charts").then((m) => m.WealthBreakdownChart),
  {
    ssr: false,
    loading: () => <div className="h-72 animate-pulse rounded-lg bg-muted/40" />,
  },
)

const NetWorthChart = dynamic(
  () => import("@/components/charts/dashboard-charts").then((m) => m.NetWorthChart),
  {
    ssr: false,
    loading: () => <div className="h-72 animate-pulse rounded-lg bg-muted/40" />,
  },
)

interface DashboardData {
  totalIncome: number
  totalExpenses: number
  netCashflow: number
  /**
   * Cash on hand: the opening balance plus recorded cash flow, minus money
   * moved into gold and stocks.
   */
  cashBalance: number
  /** Running balance carried into the next month (all-time net cash flow). */
  carriedBalance: number
  totalGoldValue: number
  totalGoldWeight: number
  totalStockValue: number
  stockCount: number
  totalWealth: number
  totalDebt: number
  loanCount: number
  recentTransactions: Array<{
    id: string
    type: string
    category: string
    amount: number
    description: string
    date: string
  }>
  monthlyData: Array<{
    month: string
    income: number
    expenses: number
    /** income − expenses for the month. */
    net: number
    /** Balance carried in from the previous month (negative for a deficit). */
    carryIn: number
    /** Running balance carried into the next month. */
    balance: number
  }>
  budgetSummary: {
    totalBudgeted: number
    totalEffective: number
    totalRollover: number
    totalSpent: number
    remaining: number
    budgetCount: number
    overBudget: number
    overBudgetEntries: Array<{
      categoryName: string
      overspent: number
      percentUsed: number
    }>
    nearLimitEntries: Array<{
      categoryName: string
      remaining: number
      percentUsed: number
    }>
  }
  latestAnalysis: {
    id: string
    month: string
    /** Budget-month label (e.g. "Sep 2026"), named after the month it ends in. */
    monthLabel?: string
    summary: string
    totalIncome: number
    totalExpenses: number
    netSavings: number
    savingsRate: number
    overBudgetCount: number
    createdAt: string
  } | null
  budget5050: {
    totalIncome: number
    needs: { total: number; target: number; percent: number }
    wants: { total: number; target: number; percent: number }
    savings: { total: number; target: number; percent: number }
    uncategorized: { total: number; percent: number }
    categorizedCount: number
    isHealthy: boolean
  } | null
}

/** Compact currency with an explicit + or − sign. Zero has no sign. */
function signedCompact(value: number): string {
  if (value > 0) return `+${formatCompactIDR(value)}`
  if (value < 0) return `−${formatCompactIDR(Math.abs(value))}`
  return formatCompactIDR(0)
}

function valueTone(value: number): string {
  if (value > 0) return "text-income"
  if (value < 0) return "text-expense"
  return "text-foreground"
}

/** The only Add transaction button on mobile. Hidden on desktop (header has it). */
function MobileAddButton() {
  return (
    <Link
      href="/transactions?add=1"
      className="fixed inset-x-3 z-40 flex min-h-[52px] items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-lg transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background lg:hidden"
      style={{ bottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
    >
      <Plus className="h-5 w-5" aria-hidden="true" />
      Add transaction
    </Link>
  )
}

function DashboardHeader({
  onRefresh,
  isFetching,
}: {
  onRefresh: () => void
  isFetching: boolean
}) {
  return (
    <div className="flex items-start justify-between gap-3 sm:items-center">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Dashboard</h1>
        <p className="mt-1 text-sm text-muted-foreground">Your complete wealth overview</p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <ThemeToggle className="hidden lg:inline-flex" />
        <Button
          variant="outline"
          size="icon"
          onClick={onRefresh}
          disabled={isFetching}
          className="min-h-[44px] min-w-[44px]"
          aria-label="Refresh dashboard"
        >
          <RefreshCw className={isFetching ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
        </Button>
        <Button asChild className="hidden min-h-[44px] lg:inline-flex">
          <Link href="/transactions?add=1">
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add transaction
          </Link>
        </Button>
      </div>
    </div>
  )
}

function StatCardSkeleton() {
  return (
    <Card>
      <CardHeader className="pb-2">
        <Skeleton className="h-4 w-24" />
      </CardHeader>
      <CardContent>
        <Skeleton className="mb-2 h-8 w-32" />
        <Skeleton className="h-3 w-20" />
      </CardContent>
    </Card>
  )
}

function WalletsCardSkeleton() {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <Skeleton className="h-5 w-24" />
        <Skeleton className="h-4 w-28" />
      </CardHeader>
      <CardContent className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="rounded-xl border border-border p-4">
            <div className="flex items-center gap-3">
              <Skeleton className="h-10 w-10 rounded-lg" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-3 w-16" />
              </div>
            </div>
            <Skeleton className="mt-4 h-6 w-32" />
          </div>
        ))}
      </CardContent>
    </Card>
  )
}

export function DashboardContent() {
  const { data, isLoading, isError, isFetching, refetch } = useQuery<DashboardData>({
    queryKey: ["dashboard"],
    queryFn: async () => {
      const res = await fetch("/api/dashboard")
      if (!res.ok) throw new Error("Failed to fetch dashboard")
      return res.json()
    },
    refetchInterval: 60_000,
  })

  const { data: netWorthData } = useQuery<{
    history: Array<{
      month: string
      label: string
      cash: number
      gold: number
      stocks: number
      debt: number
      assets: number
      total: number
    }>
  }>({
    queryKey: ["net-worth"],
    queryFn: async () => {
      const res = await fetch("/api/net-worth?months=12")
      if (!res.ok) throw new Error("Failed to fetch net worth history")
      return res.json()
    },
  })

  const netPositive = useMemo(() => (data?.netCashflow ?? 0) >= 0, [data?.netCashflow])

  const pieData = useMemo(
    () =>
      [
        { name: "Gold", value: data?.totalGoldValue ?? 0 },
        { name: "Stocks", value: data?.totalStockValue ?? 0 },
      ].filter((d) => d.value > 0),
    [data?.totalGoldValue, data?.totalStockValue],
  )

  const sparkPoints = useMemo(() => {
    const history = netWorthData?.history ?? []
    if (history.length < 2) return null
    const values = history.map((point) => point.total)
    const min = Math.min(...values)
    const max = Math.max(...values)
    const span = max - min || 1
    return values
      .map((value, i) => {
        const x = (i / (values.length - 1)) * 120
        const y = 36 - ((value - min) / span) * 30
        return `${x.toFixed(1)},${y.toFixed(1)}`
      })
      .join(" ")
  }, [netWorthData?.history])

  // Show a seeded skeleton while the dashboard first loads.
  if (isLoading) {
    return (
      <div className="space-y-6 pb-24 lg:pb-0">
        <DashboardHeader onRefresh={() => refetch()} isFetching={isFetching} />

        <div className="grid gap-4 xl:grid-cols-[1.6fr_1fr]">
          <Card className="border-0 bg-hero text-hero-foreground">
            <CardContent className="space-y-4 p-5 sm:p-6">
              <div className="h-4 w-32 animate-pulse rounded bg-hero-foreground/15" />
              <div className="h-10 w-52 animate-pulse rounded bg-hero-foreground/15" />
              <div className="h-3 w-44 animate-pulse rounded bg-hero-foreground/10" />
              <div className="flex gap-2">
                <div className="h-7 w-28 animate-pulse rounded-full bg-hero-foreground/10" />
                <div className="h-7 w-28 animate-pulse rounded-full bg-hero-foreground/10" />
              </div>
            </CardContent>
          </Card>
          <div className="grid gap-4">
            <StatCardSkeleton />
            <StatCardSkeleton />
          </div>
        </div>

        <WalletsCardSkeleton />

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <StatCardSkeleton key={i} />
          ))}
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <Skeleton className="h-80 w-full rounded-xl" />
          <Skeleton className="h-80 w-full rounded-xl" />
        </div>

        <MobileAddButton />
      </div>
    )
  }

  if (isError || !data) {
    return (
      <div className="space-y-6 pb-24 lg:pb-0">
        <DashboardHeader onRefresh={() => refetch()} isFetching={isFetching} />
        <Card role="alert">
          <CardContent className="flex flex-col items-start gap-3 py-8 text-center sm:items-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-expense-bg">
              <AlertTriangle className="h-5 w-5 text-expense" aria-hidden="true" />
            </div>
            <div>
              <p className="text-base font-semibold">Could not load your dashboard</p>
              <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
                Check your connection and try again. Your data is not changed.
              </p>
            </div>
            <Button onClick={() => refetch()} disabled={isFetching} className="min-h-[44px]">
              <RefreshCw className={isFetching ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
              Try again
            </Button>
          </CardContent>
        </Card>
        <MobileAddButton />
      </div>
    )
  }

  const hasAnyData =
    data.totalIncome > 0 ||
    data.totalExpenses > 0 ||
    data.totalGoldWeight > 0 ||
    data.stockCount > 0 ||
    data.totalDebt > 0

  const totalAssets = data.totalGoldValue + data.totalStockValue

  return (
    <div className="space-y-6 pb-24 lg:pb-0">
      <DashboardHeader onRefresh={() => refetch()} isFetching={isFetching} />

      <OnboardingCard
        hasTransactions={data.recentTransactions.length > 0}
        hasBudget={data.budgetSummary.budgetCount > 0}
        hasInvestment={data.totalGoldWeight > 0 || data.stockCount > 0}
      />

      {/* Hero: Total Net Wealth + Cash on Hand + Carried Balance */}
      <section aria-label="Net worth and cash" className="grid gap-4 xl:grid-cols-[1.6fr_1fr]">
        <Card className="relative flex flex-col overflow-hidden border-0 bg-hero text-hero-foreground shadow-md">
          <CardContent className="relative flex flex-1 flex-col justify-between gap-5 p-5 sm:p-6">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="text-sm font-medium text-hero-muted">Total Net Wealth</p>
                <p className="mt-1 text-3xl font-bold tracking-tight sm:text-4xl">
                  {formatCompactIDR(data.totalWealth)}
                </p>
                <p className="mt-1 text-xs text-hero-muted">Wallets + gold + stocks − debt</p>
              </div>
              {sparkPoints && (
                <svg
                  viewBox="0 0 120 40"
                  className="hidden h-10 w-28 shrink-0 sm:block"
                  aria-hidden="true"
                >
                  <polyline
                    fill="none"
                    stroke="var(--gold)"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={sparkPoints}
                  />
                </svg>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-gold/40 bg-gold/10 px-3 py-1 font-medium text-gold">
                <CircleDollarSign className="h-3.5 w-3.5" aria-hidden="true" />
                Gold {formatCompactIDR(data.totalGoldValue)}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-hero-foreground/15 bg-hero-foreground/10 px-3 py-1">
                <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
                Stocks {formatCompactIDR(data.totalStockValue)}
              </span>
              {data.totalDebt > 0 && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-expense/70 bg-expense/15 px-3 py-1 font-medium">
                  <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                  Debt {formatCompactIDR(data.totalDebt)}
                </span>
              )}
            </div>
          </CardContent>
        </Card>

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-1">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground">
                <Wallet className="h-4 w-4 text-muted-icon" />
                Cash on Hand
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className={`text-2xl font-bold ${valueTone(data.cashBalance)}`}>
                {signedCompact(data.cashBalance)}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                Opening balance + cash flow − asset purchases
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground">
                <Scale className="h-4 w-4 text-muted-icon" />
                Carried Balance
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className={`text-2xl font-bold ${valueTone(data.carriedBalance)}`}>
                {signedCompact(data.carriedBalance)}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">Carried into the next month</p>
            </CardContent>
          </Card>
        </div>
      </section>

      {/* Wallets */}
      <WalletsSummary />

      {/* Quick actions (all pages remain reachable; Add transaction lives in the header / mobile bar) */}
      <Card>
        <CardContent className="p-3">
          <div className="grid grid-cols-3 gap-2">
            <Button
              variant="outline"
              asChild
              className="h-auto min-h-[44px] justify-start p-3 text-sm"
            >
              <Link href="/budgets">
                <PiggyBank className="h-4 w-4 shrink-0 text-muted-icon" aria-hidden="true" />
                <span className="sm:hidden">Budgets</span>
                <span className="hidden sm:inline">Set budgets</span>
              </Link>
            </Button>
            <Button
              variant="outline"
              asChild
              className="h-auto min-h-[44px] justify-start p-3 text-sm"
            >
              <Link href="/gold">
                <CircleDollarSign
                  className="h-4 w-4 shrink-0 text-muted-icon"
                  aria-hidden="true"
                />
                <span className="sm:hidden">Gold</span>
                <span className="hidden sm:inline">Record gold</span>
              </Link>
            </Button>
            <Button
              variant="outline"
              asChild
              className="h-auto min-h-[44px] justify-start p-3 text-sm"
            >
              <Link href="/stocks">
                <TrendingUp className="h-4 w-4 shrink-0 text-muted-icon" aria-hidden="true" />
                <span className="sm:hidden">Stocks</span>
                <span className="hidden sm:inline">Add stock</span>
              </Link>
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Cash flow: KPIs, charts, forecast */}
      <section aria-labelledby="cash-flow-heading" className="space-y-4">
        <h2 id="cash-flow-heading" className="text-base font-semibold tracking-tight">
          Cash flow
        </h2>

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground">
                <TrendingUp className="h-4 w-4 text-income" />
                Income
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-income">
                +{formatCompactIDR(data.totalIncome)}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">Total income</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground">
                <TrendingDown className="h-4 w-4 text-expense" />
                Expenses
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-expense">
                −{formatCompactIDR(data.totalExpenses)}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">Total expenses</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground">
                <ArrowLeftRight className="h-4 w-4 text-muted-icon" />
                Net Cash Flow
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className={`text-2xl font-bold ${valueTone(data.netCashflow)}`}>
                {signedCompact(data.netCashflow)}
              </div>
              <Badge variant={netPositive ? "profit" : "loss"} className="mt-2">
                {netPositive ? "Surplus" : "Deficit"}
              </Badge>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground">
                <Landmark className="h-4 w-4 text-muted-icon" />
                Total Assets
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-1">
              <div className="text-2xl font-bold">{formatCompactIDR(totalAssets)}</div>
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                <span className="flex items-center gap-1">
                  <CircleDollarSign className="h-3 w-3 text-muted-icon" />
                  {data.totalGoldWeight.toFixed(2)}g gold
                </span>
                <span className="flex items-center gap-1">
                  <TrendingUp className="h-3 w-3 text-muted-icon" />
                  {data.stockCount} stocks
                </span>
              </div>
              {data.totalDebt > 0 && (
                <Badge variant="loss" className="mt-1">
                  {formatCompactIDR(data.totalDebt)} debt
                </Badge>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <MonthlyCashFlowChart data={data.monthlyData} />
          <NetWorthChart data={netWorthData?.history ?? []} />
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <WealthBreakdownChart data={pieData} />
          <ForecastCard />
        </div>
      </section>

      {/* Budgets */}
      <section aria-labelledby="budgets-heading" className="space-y-4">
        <h2 id="budgets-heading" className="text-base font-semibold tracking-tight">
          Budgets
        </h2>

        <div className="grid items-start gap-4 lg:grid-cols-2">
          {data.budgetSummary.budgetCount > 0 ? (
            <Card>
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-2">
                <div className="flex items-center gap-2">
                  <CardTitle className="text-base">Monthly Budget</CardTitle>
                  {data.budgetSummary.overBudget > 0 && (
                    <Badge variant="loss">
                      <AlertTriangle className="mr-0.5 h-3 w-3" />
                      {data.budgetSummary.overBudget} over
                    </Badge>
                  )}
                </div>
                <PiggyBank className="h-4 w-4 text-muted-icon" />
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">Budget vs Spent</span>
                    <span className="font-medium">
                      {formatCompactIDR(data.budgetSummary.totalSpent)} /{" "}
                      {formatCompactIDR(
                        data.budgetSummary.totalEffective || data.budgetSummary.totalBudgeted,
                      )}
                    </span>
                  </div>
                  {data.budgetSummary.totalRollover > 0 && (
                    <div className="flex items-center gap-1 text-xs text-income">
                      <CheckCircle2 className="h-3 w-3" />
                      <span>
                        +{formatCompactIDR(data.budgetSummary.totalRollover)} rollover from last
                        month
                      </span>
                    </div>
                  )}
                  <div
                    className="h-2.5 w-full overflow-hidden rounded-full bg-muted"
                    role="progressbar"
                    aria-label="Monthly budget used"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(
                      (data.budgetSummary.totalEffective || data.budgetSummary.totalBudgeted) > 0
                        ? Math.min(
                            (data.budgetSummary.totalSpent /
                              (data.budgetSummary.totalEffective ||
                                data.budgetSummary.totalBudgeted)) *
                              100,
                            100,
                          )
                        : 0,
                    )}
                  >
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        (data.budgetSummary.totalEffective ||
                          data.budgetSummary.totalBudgeted) > 0 &&
                        data.budgetSummary.totalSpent /
                          (data.budgetSummary.totalEffective ||
                            data.budgetSummary.totalBudgeted) >
                          0.8
                          ? "bg-gold"
                          : "bg-income"
                      }`}
                      style={{
                        width: `${
                          (data.budgetSummary.totalEffective ||
                          data.budgetSummary.totalBudgeted) >
                          0
                            ? Math.min(
                                (data.budgetSummary.totalSpent /
                                  (data.budgetSummary.totalEffective ||
                                    data.budgetSummary.totalBudgeted)) *
                                  100,
                                100,
                              )
                            : 0
                        }%`,
                      }}
                    />
                  </div>
                </div>

                {data.budgetSummary.overBudgetEntries?.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="flex items-center gap-1 text-xs font-semibold text-expense">
                      <AlertTriangle className="h-3 w-3" />
                      Over Budget
                    </h4>
                    <div className="space-y-1.5">
                      {data.budgetSummary.overBudgetEntries.map((entry) => (
                        <div
                          key={entry.categoryName}
                          className="flex items-center justify-between rounded-lg border border-expense/25 bg-expense-bg px-3 py-2"
                        >
                          <span className="text-xs font-medium">
                            {entry.categoryName.replace("_", " ")}
                          </span>
                          <span className="text-xs font-medium text-expense">
                            {formatCompactIDR(entry.overspent)} over ({entry.percentUsed}%)
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {data.budgetSummary.nearLimitEntries?.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="flex items-center gap-1 text-xs font-semibold text-foreground">
                      <AlertTriangle className="h-3 w-3 text-gold-strong dark:text-gold" />
                      Near Limit (80%+)
                    </h4>
                    <div className="space-y-1.5">
                      {data.budgetSummary.nearLimitEntries.map((entry) => (
                        <div
                          key={entry.categoryName}
                          className="flex items-center justify-between rounded-lg border border-gold/40 bg-gold-soft px-3 py-2"
                        >
                          <span className="text-xs font-medium">
                            {entry.categoryName.replace("_", " ")}
                          </span>
                          <span className="text-xs font-medium text-foreground">
                            {formatCompactIDR(entry.remaining)} left ({entry.percentUsed}%)
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between pt-1">
                  <span className="text-xs text-muted-foreground">
                    {data.budgetSummary.budgetCount} categories budgeted
                  </span>
                  <Link href="/budgets">
                    <Button variant="link" size="sm" className="h-auto p-0 text-xs">
                      Manage budgets
                    </Button>
                  </Link>
                </div>
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Monthly Budget</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col items-center justify-center py-6 text-center">
                <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-muted">
                  <PiggyBank className="h-5 w-5 text-muted-icon" />
                </div>
                <p className="text-sm font-medium">No monthly budget yet</p>
                <p className="mb-3 mt-1 max-w-xs text-xs text-muted-foreground">
                  Set a limit for each spending category to track this month.
                </p>
                <Button asChild size="sm">
                  <Link href="/budgets">Set up budgets</Link>
                </Button>
              </CardContent>
            </Card>
          )}

          {data.budget5050 && data.budget5050.totalIncome > 0 && (
            <Card>
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-2">
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle className="flex items-center gap-1.5 text-base">
                    <Percent className="h-4 w-4 text-muted-icon" />
                    50/30/20 Budget Rule
                  </CardTitle>
                  {data.budget5050.isHealthy ? (
                    <Badge variant="profit">
                      <CheckCircle2 className="mr-0.5 h-3 w-3" />
                      On Track
                    </Badge>
                  ) : (
                    <Badge variant="loss">
                      <AlertTriangle className="mr-0.5 h-3 w-3" />
                      Needs Attention
                    </Badge>
                  )}
                </div>
                <Button variant="link" size="sm" className="h-auto p-0 text-xs" asChild>
                  <Link href="/settings">Configure</Link>
                </Button>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  <div className="space-y-4">
                    {/* Needs */}
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <Home className="h-4 w-4 text-primary" />
                          <span className="text-sm font-medium">Needs</span>
                          <span className="text-[11px] text-muted-foreground">(50% target)</span>
                        </div>
                        <div className="flex items-center gap-2 text-sm">
                          <span className="text-muted-foreground">
                            {formatCompactIDR(data.budget5050.needs.total)}
                          </span>
                          <span className="text-xs text-muted-foreground">/</span>
                          <span className="text-muted-foreground">
                            {formatCompactIDR(data.budget5050.needs.target)}
                          </span>
                          <Badge
                            variant={
                              data.budget5050.needs.percent <= 50 ? "secondary" : "loss"
                            }
                          >
                            {data.budget5050.needs.percent.toFixed(1)}%
                          </Badge>
                        </div>
                      </div>
                      <div
                        className="h-2.5 w-full overflow-hidden rounded-full bg-muted"
                        role="progressbar"
                        aria-label="Needs budget used against 50% target"
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={Math.round(Math.min(data.budget5050.needs.percent, 100))}
                      >
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${
                            data.budget5050.needs.percent <= 50 ? "bg-primary" : "bg-expense"
                          }`}
                          style={{
                            width: `${Math.min(data.budget5050.needs.percent, 100)}%`,
                          }}
                        />
                      </div>
                      {data.budget5050.needs.percent > 50 && (
                        <p className="flex items-center gap-1 text-xs text-expense">
                          <AlertTriangle className="mt-0.5 h-3 w-3" />
                          {formatCompactIDR(
                            data.budget5050.needs.total - data.budget5050.needs.target,
                          )}{" "}
                          over target
                        </p>
                      )}
                    </div>

                    {/* Wants */}
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <Sparkles className="h-4 w-4 text-gold-strong dark:text-gold" />
                          <span className="text-sm font-medium">Wants</span>
                          <span className="text-[11px] text-muted-foreground">(30% target)</span>
                        </div>
                        <div className="flex items-center gap-2 text-sm">
                          <span className="text-muted-foreground">
                            {formatCompactIDR(data.budget5050.wants.total)}
                          </span>
                          <span className="text-xs text-muted-foreground">/</span>
                          <span className="text-muted-foreground">
                            {formatCompactIDR(data.budget5050.wants.target)}
                          </span>
                          <Badge
                            variant={
                              data.budget5050.wants.percent <= 30 ? "secondary" : "loss"
                            }
                          >
                            {data.budget5050.wants.percent.toFixed(1)}%
                          </Badge>
                        </div>
                      </div>
                      <div
                        className="h-2.5 w-full overflow-hidden rounded-full bg-muted"
                        role="progressbar"
                        aria-label="Wants budget used against 30% target"
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={Math.round(Math.min(data.budget5050.wants.percent, 100))}
                      >
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${
                            data.budget5050.wants.percent <= 30 ? "bg-gold" : "bg-expense"
                          }`}
                          style={{
                            width: `${Math.min(data.budget5050.wants.percent, 100)}%`,
                          }}
                        />
                      </div>
                      {data.budget5050.wants.percent > 30 && (
                        <p className="flex items-center gap-1 text-xs text-expense">
                          <AlertTriangle className="mt-0.5 h-3 w-3" />
                          {formatCompactIDR(
                            data.budget5050.wants.total - data.budget5050.wants.target,
                          )}{" "}
                          over target
                        </p>
                      )}
                    </div>

                    {/* Savings */}
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <PiggyBank className="h-4 w-4 text-income" />
                          <span className="text-sm font-medium">Savings</span>
                          <span className="text-[11px] text-muted-foreground">(20% target)</span>
                        </div>
                        <div className="flex items-center gap-2 text-sm">
                          <span className="text-muted-foreground">
                            {formatCompactIDR(data.budget5050.savings.total)}
                          </span>
                          <span className="text-xs text-muted-foreground">/</span>
                          <span className="text-muted-foreground">
                            {formatCompactIDR(data.budget5050.savings.target)}
                          </span>
                          <Badge
                            variant={data.budget5050.savings.percent >= 20 ? "secondary" : "loss"}
                          >
                            {data.budget5050.savings.percent.toFixed(1)}%
                          </Badge>
                        </div>
                      </div>
                      <div
                        className="h-2.5 w-full overflow-hidden rounded-full bg-muted"
                        role="progressbar"
                        aria-label="Savings used against 20% target"
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={Math.round(Math.min(data.budget5050.savings.percent, 100))}
                      >
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${
                            data.budget5050.savings.percent >= 20 ? "bg-income" : "bg-expense"
                          }`}
                          style={{
                            width: `${Math.min(data.budget5050.savings.percent, 100)}%`,
                          }}
                        />
                      </div>
                      {data.budget5050.savings.percent < 20 && (
                        <p className="flex items-center gap-1 text-xs text-expense">
                          <AlertTriangle className="mt-0.5 h-3 w-3" />
                          {formatCompactIDR(
                            data.budget5050.savings.target - data.budget5050.savings.total,
                          )}{" "}
                          short of target
                        </p>
                      )}
                    </div>
                  </div>

                  {data.budget5050.uncategorized.total > 0 && (
                    <div className="rounded-lg border border-gold/40 bg-gold-soft px-3 py-2">
                      <div className="flex items-start gap-2">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-gold-strong dark:text-gold" />
                        <div>
                          <p className="text-xs font-medium text-foreground">
                            {formatCompactIDR(data.budget5050.uncategorized.total)} uncategorized
                            expenses
                          </p>
                          <p className="mt-0.5 text-[11px] text-muted-foreground">
                            Assign rule types to all expense categories in Settings for an accurate
                            50/30/20 breakdown.
                          </p>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          )}
        </div>

        {data.latestAnalysis && (
          <Link
            href="/analysis"
            className="group block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            <Card className="border-primary/25 transition-colors group-hover:border-primary/50">
              <CardContent className="p-5">
                <div className="mb-3 flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-9 w-9 items-center justify-center rounded-full bg-primary-soft">
                      <Brain className="h-4 w-4 text-primary" />
                    </div>
                    <div>
                      <p className="flex items-center gap-1.5 text-sm font-semibold">
                        AI Monthly Analysis
                        <Sparkles className="h-3.5 w-3.5 text-primary" />
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {data.latestAnalysis.monthLabel ?? data.latestAnalysis.month} &bull;
                        Generated{" "}
                        {new Date(data.latestAnalysis.createdAt).toLocaleDateString("en-US")}
                      </p>
                    </div>
                  </div>
                  <div className="hidden items-center gap-1.5 text-xs font-medium text-primary transition-opacity group-hover:opacity-100 sm:flex lg:opacity-80">
                    View full report
                    <span className="text-base leading-none">&rarr;</span>
                  </div>
                </div>

                <div className="flex flex-wrap gap-x-5 gap-y-3">
                  <div>
                    <p className="text-xs text-muted-foreground">Income</p>
                    <p className="text-sm font-semibold text-income">
                      +{formatCompactIDR(data.latestAnalysis.totalIncome)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Expenses</p>
                    <p className="text-sm font-semibold text-expense">
                      −{formatCompactIDR(data.latestAnalysis.totalExpenses)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Net Savings</p>
                    <p
                      className={`text-sm font-semibold ${valueTone(
                        data.latestAnalysis.netSavings,
                      )}`}
                    >
                      {signedCompact(data.latestAnalysis.netSavings)}
                    </p>
                  </div>
                  <div>
                    <p className="flex items-center gap-0.5 text-xs text-muted-foreground">
                      <Percent className="h-3 w-3" />
                      Savings Rate
                    </p>
                    <p
                      className={`text-sm font-semibold ${
                        data.latestAnalysis.savingsRate >= 20
                          ? "text-income"
                          : data.latestAnalysis.savingsRate >= 10
                            ? "text-foreground"
                            : "text-expense"
                      }`}
                    >
                      {data.latestAnalysis.savingsRate.toFixed(1)}%
                    </p>
                  </div>
                  {data.latestAnalysis.overBudgetCount > 0 && (
                    <div>
                      <p className="text-xs text-muted-foreground">Over Budget</p>
                      <p className="text-sm font-semibold text-expense">
                        {data.latestAnalysis.overBudgetCount}{" "}
                        {data.latestAnalysis.overBudgetCount === 1 ? "category" : "categories"}
                      </p>
                    </div>
                  )}
                </div>

                <p className="mt-3 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                  {data.latestAnalysis.summary
                    .replace(/## /g, "")
                    .replace(/### /g, "")
                    .replace(/[*_]/g, "")
                    .split("\n")
                    .filter((l) => l.trim())
                    .slice(0, 2)
                    .join(" · ")}
                </p>
              </CardContent>
            </Card>
          </Link>
        )}
      </section>

      {/* Recent Transactions */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="text-base">Recent Transactions</CardTitle>
          <Link href="/transactions">
            <Button variant="link" size="sm" className="h-auto p-0 text-xs">
              View all
            </Button>
          </Link>
        </CardHeader>
        <CardContent className="space-y-2">
          {data.recentTransactions && data.recentTransactions.length > 0 ? (
            <div className="space-y-2">
              {data.recentTransactions.map((tx) => (
                <div
                  key={tx.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-border p-3 transition-colors hover:bg-muted/50"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                        tx.type === "INCOME"
                          ? "bg-income-bg text-income"
                          : "bg-expense-bg text-expense"
                      }`}
                    >
                      {tx.type === "INCOME" ? (
                        <TrendingUp className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <TrendingDown className="h-4 w-4" aria-hidden="true" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{tx.description}</p>
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <span className="truncate">{tx.category.replace("_", " ")}</span>
                        <span>&bull;</span>
                        <span>
                          {new Date(tx.date).toLocaleDateString("en-US", {
                            month: "short",
                            day: "numeric",
                          })}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div
                    className={`shrink-0 text-sm font-semibold ${
                      tx.type === "INCOME" ? "text-income" : "text-expense"
                    }`}
                  >
                    {tx.type === "INCOME" ? "+" : "−"}
                    {formatIDR(tx.amount)}
                  </div>
                </div>
              ))}
            </div>
          ) : hasAnyData ? (
            <div className="py-6 text-center">
              <p className="text-sm text-muted-foreground">No recent transactions this month.</p>
              <p className="mt-1 text-xs text-muted-foreground lg:hidden">
                Use the Add transaction button below.
              </p>
              <Link href="/transactions?add=1" className="hidden lg:inline-block">
                <Button variant="outline" size="sm" className="mt-3">
                  <Plus className="mr-1 h-4 w-4" />
                  Add transaction
                </Button>
              </Link>
            </div>
          ) : (
            <div className="py-8 text-center">
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-muted">
                <Plus className="h-6 w-6 text-muted-icon" />
              </div>
              <p className="mb-1 text-sm font-medium">
                Get started by adding your first transaction
              </p>
              <p className="text-xs text-muted-foreground">
                Track income and expenses to see your financial overview.
              </p>
              <p className="mt-2 text-xs text-muted-foreground lg:hidden">
                Use the Add transaction button below.
              </p>
              <Link href="/transactions?add=1" className="hidden lg:inline-block">
                <Button variant="outline" size="sm" className="mt-3">
                  <Plus className="mr-1 h-4 w-4" />
                  Add your first transaction
                </Button>
              </Link>
            </div>
          )}
        </CardContent>
      </Card>

      <MobileAddButton />
    </div>
  )
}
