"use client"

import { useState } from "react"
import { Download, Loader2 } from "lucide-react"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { toast } from "sonner"

/**
 * Download a single JSON backup containing all of the user's financial data.
 * The endpoint sets a dated filename; the blob is fetched (rather than using a
 * plain link) so errors can be surfaced as a toast instead of navigating to a
 * JSON error page.
 */
export function BackupCard() {
  const [exporting, setExporting] = useState(false)

  async function handleExport() {
    setExporting(true)
    try {
      const res = await fetch("/api/user/export")
      if (!res.ok) {
        const body = await res
          .json()
          .catch(() => ({ error: "Export failed" }))
        throw new Error(body.error || "Export failed")
      }

      const disposition = res.headers.get("Content-Disposition") ?? ""
      const filename =
        disposition.match(/filename="([^"]+)"/)?.[1] ?? "grandwealth-backup.json"

      const url = URL.createObjectURL(await res.blob())
      const link = document.createElement("a")
      link.href = url
      link.download = filename
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)

      toast.success("Backup downloaded")
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Export failed")
    } finally {
      setExporting(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Download className="h-5 w-5" />
          Data &amp; Backup
        </CardTitle>
        <CardDescription>
          Download a portable copy of your financial data
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          One JSON file with your transactions, budgets, gold and stock
          holdings, savings, loans, goals, recurring schedules, and monthly
          analyses. Passwords and widget tokens are never included.
        </p>
        <Button
          variant="outline"
          size="sm"
          onClick={handleExport}
          disabled={exporting}
        >
          {exporting ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Download className="h-4 w-4" />
          )}
          {exporting ? "Preparing…" : "Download backup"}
        </Button>
      </CardContent>
    </Card>
  )
}
