"use client"

import { useState, useEffect } from "react"
import { Sidebar } from "./sidebar"
import { Menu, Search, Wallet } from "lucide-react"
import { Button } from "@/components/ui/button"
import { ThemeToggle } from "@/components/theme-toggle"
import { CommandPalette } from "./command-palette"

export function DashboardLayout({ children }: { children: React.ReactNode }) {
  const [isMobileOpen, setIsMobileOpen] = useState(false)
  const [isPaletteOpen, setIsPaletteOpen] = useState(false)

  // Lock body scroll when mobile sidebar is open
  useEffect(() => {
    if (isMobileOpen) {
      document.body.style.overflow = "hidden"
    } else {
      document.body.style.overflow = ""
    }
    return () => {
      document.body.style.overflow = ""
    }
  }, [isMobileOpen])

  return (
    <div className="flex min-h-screen">
      <Sidebar
        isMobileOpen={isMobileOpen}
        onMobileClose={() => setIsMobileOpen(false)}
        onOpenCommandPalette={() => setIsPaletteOpen(true)}
      />
      <CommandPalette open={isPaletteOpen} onOpenChange={setIsPaletteOpen} />
      {/* min-w-0: without it this flex item refuses to shrink below its
          content's min-content width, which pushes the whole page wider than
          the phone screen instead of letting inner content scroll. */}
      <main className="min-w-0 flex-1 bg-background lg:ml-64">
        {/* Mobile header with hamburger */}
        <div className="sticky top-0 z-30 flex items-center gap-2 border-b border-border bg-card/95 px-3 py-2 backdrop-blur supports-backdrop-filter:bg-card/80 lg:hidden">
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => setIsMobileOpen(true)}
            // px, not rem: keeps a 44px tap target even though the rem base
            // shrinks below the sm: breakpoint.
            className="min-h-[44px] min-w-[44px]"
            aria-label="Open sidebar menu"
          >
            <Menu className="h-5 w-5" />
          </Button>
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <Wallet className="h-4 w-4" />
            </span>
            <span className="font-bold tracking-tight">
              Grand<span className="text-primary">Wealth</span>
            </span>
          </div>
          <div className="ml-auto flex items-center gap-1">
            <ThemeToggle className="min-h-[44px] min-w-[44px]" />
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => setIsPaletteOpen(true)}
              className="min-h-[44px] min-w-[44px]"
              aria-label="Search pages and actions"
            >
              <Search className="h-5 w-5" />
            </Button>
          </div>
        </div>
        <div className="p-3 sm:p-6 lg:p-8">{children}</div>
      </main>
    </div>
  )
}
