"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { cn } from "@/lib/utils"
import { useQuery } from "@tanstack/react-query"
import { LogOut, Wallet, X, Search, Shield } from "lucide-react"
import { signOut, useSession } from "next-auth/react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { ThemeToggle } from "@/components/theme-toggle"
import { NAV_ITEMS } from "@/lib/navigation"

interface SidebarProps {
  isMobileOpen: boolean
  onMobileClose: () => void
  onOpenCommandPalette: () => void
}

export function Sidebar({ isMobileOpen, onMobileClose, onOpenCommandPalette }: SidebarProps) {
  const pathname = usePathname()
  const { data: session } = useSession()
  const isAdmin = session?.user?.role === "ADMIN"

  // Admin panel entry — appended to the nav only for admins. The /admin
  // layout additionally enforces the role server-side.
  const items = isAdmin
    ? [...NAV_ITEMS, { href: "/admin", label: "Admin", icon: Shield }]
    : NAV_ITEMS

  // Fetch budget alert count for sidebar badge (lightweight endpoint)
  const { data: budgetSummary } = useQuery<{ overBudget: number }>({
    queryKey: ["budget-summary"],
    queryFn: async () => {
      const res = await fetch("/api/budgets/summary")
      if (!res.ok) throw new Error("Failed to fetch budget summary")
      return res.json()
    },
    refetchInterval: 300_000,
    staleTime: 120_000,
  })

  const overBudgetCount = budgetSummary?.overBudget ?? 0

  // Pending Pro trial requests — the admin panel's notification badge.
  // Keyed as a child of ["admin-trial-requests"] so the admin page's
  // invalidations refresh it without sharing the same cache entry.
  const { data: pendingTrialRequests } = useQuery<{
    pagination: { total: number }
  }>({
    queryKey: ["admin-trial-requests", "pending-count"],
    queryFn: async () => {
      const res = await fetch("/api/admin/trial-requests?status=PENDING&pageSize=1")
      if (!res.ok) throw new Error("Failed to fetch trial requests")
      return res.json()
    },
    enabled: isAdmin,
    refetchInterval: 300_000,
    staleTime: 120_000,
  })

  const pendingTrialCount = pendingTrialRequests?.pagination.total ?? 0

  const renderNavItems = (onClick?: () => void) =>
    items.map((item) => {
      const isActive = pathname.startsWith(item.href)
      return (
        <Link
          key={item.href}
          href={item.href}
          onClick={onClick}
          aria-current={isActive ? "page" : undefined}
          className={cn(
            "flex min-h-[44px] items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
            isActive
              ? "bg-sidebar-primary text-sidebar-primary-foreground shadow-sm"
              : "text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
          )}
        >
          <item.icon
            className={cn(
              "h-[18px] w-[18px] shrink-0",
              isActive ? "text-sidebar-primary-foreground" : "text-muted-icon",
            )}
          />
          <span className="flex-1">{item.label}</span>
          {item.href === "/budgets" && overBudgetCount > 0 && (
            <Badge
              variant="loss"
              className="flex h-5 min-w-5 items-center justify-center px-1 text-[10px]"
            >
              {overBudgetCount}
            </Badge>
          )}
          {item.href === "/admin" && pendingTrialCount > 0 && (
            <Badge
              className="flex h-5 min-w-5 items-center justify-center px-1 text-[10px]"
              title={`${pendingTrialCount} pending trial request${
                pendingTrialCount === 1 ? "" : "s"
              }`}
            >
              {pendingTrialCount}
            </Badge>
          )}
        </Link>
      )
    })

  return (
    <>
      {/* Mobile backdrop */}
      {isMobileOpen && (
        <div
          className="fixed inset-0 z-40 touch-none bg-overlay backdrop-blur-sm lg:hidden"
          onClick={onMobileClose}
        />
      )}

      {/* Sidebar */}
      <aside
        className={cn(
          "fixed left-0 top-0 z-50 flex h-full w-64 max-w-[calc(100vw-3rem)] flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-transform duration-300 ease-in-out",
          "lg:z-40 lg:translate-x-0",
          isMobileOpen ? "translate-x-0" : "-translate-x-full",
        )}
      >
        {/* Logo + Close button */}
        <div className="flex h-16 items-center justify-between border-b border-sidebar-border px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
              <Wallet className="h-5 w-5" />
            </span>
            <span className="text-lg font-bold tracking-tight">
              Grand<span className="text-primary">Wealth</span>
            </span>
          </div>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onMobileClose}
            className="min-h-[44px] min-w-[44px] text-sidebar-foreground/80 hover:text-sidebar-foreground lg:hidden"
            aria-label="Close sidebar menu"
          >
            <X className="h-5 w-5" />
          </Button>
        </div>

        {/* Navigation */}
        <nav className="flex-1 space-y-1 overflow-y-auto p-4">
          <button
            type="button"
            onClick={onOpenCommandPalette}
            className="mb-3 flex min-h-[44px] w-full items-center gap-2 rounded-lg border border-sidebar-border bg-background px-3 py-2 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
            aria-label="Search pages and actions"
          >
            <Search className="h-4 w-4 shrink-0 text-muted-icon" />
            <span className="flex-1 truncate text-left">Search…</span>
            <kbd className="rounded border border-sidebar-border px-1.5 py-0.5 font-mono text-[10px] leading-none">
              ⌘K
            </kbd>
          </button>
          {renderNavItems(onMobileClose)}
        </nav>

        {/* User & Theme */}
        <div className="space-y-3 border-t border-sidebar-border p-4">
          <div className="flex items-center gap-3 px-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-primary-soft text-xs font-semibold text-primary">
              {session?.user?.name?.[0]?.toUpperCase() || "U"}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{session?.user?.name || "User"}</p>
              <p className="truncate text-xs text-muted-foreground">{session?.user?.email || ""}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <ThemeToggle
              align="start"
              className="min-h-[40px] min-w-[40px] border-sidebar-border bg-transparent shadow-none hover:bg-sidebar-accent"
            />
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => signOut()}
              className="ml-auto min-h-[40px] min-w-[40px] text-muted-icon hover:text-foreground"
              aria-label="Sign out"
            >
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </aside>
    </>
  )
}
