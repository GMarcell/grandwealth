"use client"

import { useQuery } from "@tanstack/react-query"
import { format } from "date-fns"
import { ArrowRight, CalendarClock, TrendingDown, TrendingUp, Wallet } from "lucide-react"
import Link from "next/link"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { formatCompactIDR, formatIDR } from "@/lib/utils"

interface ForecastEvent {
  id: string
  recurringId: string
  date: string
  type: "INCOME" | "EXPENSE"
  category: string
  description: string
  amount: number
}

interface ForecastData {
  windowDays: number
  startBalance: number
  projectedIncome: number
  projectedExpenses: number
  netChange: number
  endBalance: number
  events: ForecastEvent[]
}

export function ForecastCard() {
  const { data, isLoading, isError } = useQuery<ForecastData | null>({
    queryKey: ["forecast"],
    queryFn: async () => {
      const res = await fetch("/api/forecast")
      // Pro-only endpoint — free users simply don't see the card.
      if (res.status === 401 || res.status === 403) return null
      if (!res.ok) throw new Error("Failed to fetch forecast")
      return res.json()
    },
    staleTime: 5 * 60_000,
    retry: false,
  })

  if (isError || data === null) return null

  if (isLoading) {
    return (
      <Card>
        <CardHeader className="pb-2">
          <Skeleton className="h-4 w-40" />
        </CardHeader>
        <CardContent className="space-y-3">
          <Skeleton className="h-8 w-32" />
          <Skeleton className="h-16 w-full" />
        </CardContent>
      </Card>
    )
  }

  if (!data) return null

  const positive = data.netChange >= 0
  const upcoming = data.events.slice(0, 5)
  const remaining = data.events.length - upcoming.length

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-2">
        <CardTitle className="flex items-center gap-1.5 text-base">
          <CalendarClock className="h-4 w-4 text-muted-icon" />
          {data.windowDays}-Day Cash Flow Forecast
        </CardTitle>
        <Button variant="link" size="sm" className="h-auto p-0 text-xs" asChild>
          <Link href="/recurring">Manage recurring</Link>
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        {data.events.length === 0 ? (
          <div className="py-4 text-center">
            <div className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-muted">
              <CalendarClock className="h-5 w-5 text-muted-icon" />
            </div>
            <p className="mb-1 text-sm font-medium">
              No recurring income or bills in the next {data.windowDays} days
            </p>
            <p className="mb-3 text-xs text-muted-foreground">
              Set up recurring transactions to see where your cash will land.
            </p>
            <Button variant="outline" size="sm" asChild>
              <Link href="/recurring">
                Add recurring transaction
                <ArrowRight className="ml-1 h-3.5 w-3.5" />
              </Link>
            </Button>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div>
                <p className="flex items-center gap-1 text-xs text-muted-foreground">
                  <Wallet className="h-3 w-3 text-muted-icon" />
                  Cash today
                </p>
                <p className="text-sm font-semibold">
                  {data.startBalance < 0 ? "−" : ""}
                  {formatCompactIDR(Math.abs(data.startBalance))}
                </p>
              </div>
              <div>
                <p className="flex items-center gap-1 text-xs text-muted-foreground">
                  <TrendingUp className="h-3 w-3 text-income" />
                  Projected in
                </p>
                <p className="text-sm font-semibold text-income">
                  +{formatCompactIDR(data.projectedIncome)}
                </p>
              </div>
              <div>
                <p className="flex items-center gap-1 text-xs text-muted-foreground">
                  <TrendingDown className="h-3 w-3 text-expense" />
                  Projected out
                </p>
                <p className="text-sm font-semibold text-expense">
                  −{formatCompactIDR(data.projectedExpenses)}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">In {data.windowDays} days</p>
                <p
                  className={`text-sm font-semibold ${
                    data.endBalance >= 0 ? "text-income" : "text-expense"
                  }`}
                >
                  {data.endBalance < 0 ? "−" : ""}
                  {formatCompactIDR(Math.abs(data.endBalance))}
                </p>
                <Badge variant={positive ? "profit" : "loss"} className="mt-1 text-[10px]">
                  {positive ? "+" : "−"}
                  {formatCompactIDR(Math.abs(data.netChange))} net
                </Badge>
              </div>
            </div>

            <div className="space-y-1.5">
              <h4 className="text-xs font-semibold text-muted-foreground">Upcoming</h4>
              {upcoming.map((event) => (
                <div
                  key={event.id}
                  className="flex items-center justify-between rounded-lg border border-border px-3 py-2"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="w-12 shrink-0 text-xs text-muted-foreground">
                      {format(new Date(event.date), "MMM d")}
                    </span>
                    <span className="truncate text-xs font-medium">{event.description}</span>
                    <span className="hidden truncate text-[10px] text-muted-foreground sm:inline">
                      {event.category.replace("_", " ")}
                    </span>
                  </div>
                  <span
                    className={`shrink-0 text-xs font-medium ${
                      event.type === "INCOME" ? "text-income" : "text-expense"
                    }`}
                  >
                    {event.type === "INCOME" ? "+" : "−"}
                    {formatIDR(event.amount)}
                  </span>
                </div>
              ))}
              {remaining > 0 && (
                <p className="text-[11px] text-muted-foreground">
                  +{remaining} more recurring {remaining === 1 ? "item" : "items"} in the next{" "}
                  {data.windowDays} days
                </p>
              )}
            </div>

            <p className="text-[11px] text-muted-foreground">
              Based on active recurring transactions. One-off planned spending isn&apos;t included.
            </p>
          </>
        )}
      </CardContent>
    </Card>
  )
}
