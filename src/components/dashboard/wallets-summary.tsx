"use client"

import Link from "next/link"
import { useQuery } from "@tanstack/react-query"
import { Banknote, Landmark, RefreshCw, Smartphone, Wallet as WalletIcon } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { formatIDR } from "@/lib/utils"
import { apiGet } from "@/lib/api-get"

type WalletType = "CASH" | "BANK" | "EWALLET"

interface WalletItem {
  id: string
  name: string
  type: WalletType
  openingBalance: number
  archived: boolean
  balance: number
}

interface WalletsResponse {
  wallets: WalletItem[]
  totalWalletBalance: number
  cashOnHand: number
}

const TYPE_META: Record<WalletType, { label: string; icon: typeof Banknote }> = {
  CASH: { label: "Cash", icon: Banknote },
  BANK: { label: "Bank", icon: Landmark },
  EWALLET: { label: "E-Wallet", icon: Smartphone },
}

/**
 * Dashboard wallet summary. Reads the same /api/wallets endpoint as the
 * Wallets page. Archived wallets are hidden; CASH wallets get a "Cash on Hand"
 * label so they are easy to tell apart. Amounts are shown as served by the API.
 */
export function WalletsSummary() {
  const { data, isLoading, isError, refetch, isFetching } = useQuery<WalletsResponse>({
    queryKey: ["wallets"],
    queryFn: () => apiGet<WalletsResponse>("/api/wallets"),
  })

  if (isLoading) {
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

  if (isError) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Wallets</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-muted-foreground">
              Could not load your wallets. Check your connection and try again.
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => refetch()}
              disabled={isFetching}
              className="min-h-[44px]"
            >
              <RefreshCw className={isFetching ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
              Try again
            </Button>
          </div>
        </CardContent>
      </Card>
    )
  }

  const activeWallets = (data?.wallets ?? []).filter((wallet) => !wallet.archived)
  const totalActive = activeWallets.reduce((sum, wallet) => sum + wallet.balance, 0)

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-2">
        <div className="flex items-baseline gap-2">
          <CardTitle className="text-base">Wallets</CardTitle>
          <span className="text-xs text-muted-foreground">
            {activeWallets.length} active
            {data && data.wallets.length > activeWallets.length ? ", archived hidden" : ""}
          </span>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-sm font-semibold">{formatIDR(totalActive)}</span>
          <Button variant="link" size="sm" className="h-auto p-0 text-xs" asChild>
            <Link href="/wallets">Manage wallets</Link>
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {activeWallets.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-6 text-center">
            <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-muted">
              <WalletIcon className="h-5 w-5 text-muted-icon" />
            </div>
            <p className="text-sm font-medium">No active wallets</p>
            <p className="mb-3 mt-1 text-xs text-muted-foreground">
              Add a wallet to see its balance here.
            </p>
            <Button asChild size="sm">
              <Link href="/wallets">Go to wallets</Link>
            </Button>
          </div>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {activeWallets.map((wallet) => {
              const meta = TYPE_META[wallet.type]
              const Icon = meta.icon
              return (
                <li
                  key={wallet.id}
                  className="rounded-xl border border-border bg-background p-4 transition-colors hover:border-primary/40"
                >
                  <div className="flex items-start gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">
                      <Icon className="h-5 w-5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="truncate text-sm font-semibold">{wallet.name}</p>
                        {wallet.type === "CASH" && (
                          <Badge className="px-2 py-0 text-[10px] font-medium">
                            <Banknote className="h-3 w-3" />
                            Cash on Hand
                          </Badge>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-muted-foreground">{meta.label}</p>
                    </div>
                  </div>
                  <p className="mt-3 text-lg font-bold tracking-tight">
                    {formatIDR(wallet.balance)}
                  </p>
                </li>
              )
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
