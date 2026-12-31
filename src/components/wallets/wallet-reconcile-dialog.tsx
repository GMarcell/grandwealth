"use client"

import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Loader2, Scale, Trash2 } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { confirmDialog } from "@/components/ui/confirm-dialog"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { apiGet } from "@/lib/api-get"
import { apiMutate, isQueuedResult } from "@/lib/api-mutate"
import { getJakartaDateKey, JAKARTA_TIME_ZONE } from "@/lib/jakarta-date"
import { formatDate, formatIDR } from "@/lib/utils"

interface ReconcileWallet {
  id: string
  name: string
  archived: boolean
}

interface PreviewResponse {
  walletId: string
  walletName: string
  date: string
  recordedBalance: number
  realBalance: number
  difference: number
  hasDifference: boolean
  canConfirm: boolean
  archived: boolean
}

interface Adjustment {
  id: string
  walletId: string
  amount: number
  date: string
  kind: "MIGRATED_SAVINGS" | "RECONCILIATION"
  recordedBalance: number | null
  realBalance: number | null
  note: string | null
  createdAt: string
}

interface AdjustmentsResponse {
  wallet: ReconcileWallet
  adjustments: Adjustment[]
}

interface WalletReconcileDialogProps {
  wallet: ReconcileWallet
  onClose: () => void
  onChanged: () => void
}

export function WalletReconcileDialog({
  wallet,
  onClose,
  onChanged,
}: WalletReconcileDialogProps) {
  const queryClient = useQueryClient()
  const todayWib = getJakartaDateKey()
  const [date, setDate] = useState(todayWib)
  const [realBalance, setRealBalance] = useState("")
  const [note, setNote] = useState("")
  const [preview, setPreview] = useState<PreviewResponse | null>(null)
  const [error, setError] = useState("")

  const historyQuery = useQuery<AdjustmentsResponse>({
    queryKey: ["wallet-adjustments", wallet.id],
    queryFn: () => apiGet<AdjustmentsResponse>(`/api/wallets/${wallet.id}/adjustments`),
  })

  function refresh() {
    queryClient.invalidateQueries({ queryKey: ["wallet-adjustments", wallet.id] })
    onChanged()
  }

  function clearPreview() {
    setPreview(null)
    setError("")
  }

  function parsedRealBalance(): number | null {
    if (realBalance.trim() === "") return null
    const value = Number(realBalance)
    return Number.isFinite(value) ? value : null
  }

  const previewMutation = useMutation({
    mutationFn: async () => {
      const value = parsedRealBalance()
      if (value === null) throw new Error("Enter a valid real balance")
      const params = new URLSearchParams({ date, realBalance: String(value) })
      return apiGet<PreviewResponse>(`/api/wallets/${wallet.id}/reconcile?${params}`, {
        cache: "no-store",
      })
    },
    onSuccess: (result) => {
      setPreview(result)
      setError("")
    },
    onError: (err) => {
      setPreview(null)
      setError(err instanceof Error ? err.message : "Failed to preview the balance")
    },
  })

  const confirmMutation = useMutation({
    mutationFn: async () => {
      const value = parsedRealBalance()
      if (value === null) throw new Error("Enter a valid real balance")
      if (!preview) throw new Error("Preview the balance first")
      return apiMutate(`/api/wallets/${wallet.id}/reconcile`, {
        method: "POST",
        body: {
          date,
          realBalance: value,
          expectedRecordedBalance: preview.recordedBalance,
          note: note.trim() || undefined,
        },
      })
    },
    onSuccess: (result) => {
      const queued = isQueuedResult(result)
      toast[queued ? "info" : "success"](
        queued ? "Saved offline — will sync when you reconnect" : "Balance adjusted",
      )
      setPreview(null)
      setRealBalance("")
      setNote("")
      setError("")
      refresh()
    },
    onError: (err) => {
      const message = err instanceof Error ? err.message : "Failed to record the adjustment"
      // A conflict means the preview is stale, so make the user preview again.
      if (message.includes("Preview the balance again")) setPreview(null)
      setError(message)
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (entryId: string) =>
      apiMutate(`/api/wallets/${wallet.id}/adjustments/${entryId}`, { method: "DELETE" }),
    onSuccess: (result) => {
      const queued = isQueuedResult(result)
      toast[queued ? "info" : "success"](
        queued ? "Deleted offline — will sync when you reconnect" : "Adjustment deleted",
      )
      refresh()
    },
    onError: (err) =>
      toast.error(err instanceof Error ? err.message : "Failed to delete adjustment"),
  })

  const adjustments = historyQuery.data?.adjustments ?? []
  const canPreview =
    !wallet.archived &&
    parsedRealBalance() !== null &&
    date.length > 0 &&
    !previewMutation.isPending
  const canConfirm =
    !!preview?.canConfirm && !confirmMutation.isPending && !wallet.archived

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Scale className="h-5 w-5" />
            Reconcile {wallet.name}
          </DialogTitle>
          <DialogDescription>
            Enter the real balance. This corrects the wallet balance and net worth history only.
            It does not count as income or expense.
          </DialogDescription>
        </DialogHeader>

        {wallet.archived ? (
          <div className="rounded-lg border bg-muted/40 p-3 text-sm text-muted-foreground">
            Archived wallets cannot be reconciled, and their adjustments cannot be deleted.
          </div>
        ) : (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault()
              if (canPreview) previewMutation.mutate()
            }}
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="reconcileRealBalance">Real balance (Rp)</Label>
                <Input
                  id="reconcileRealBalance"
                  type="number"
                  step="any"
                  inputMode="decimal"
                  placeholder="e.g. 1500000"
                  value={realBalance}
                  onChange={(e) => {
                    setRealBalance(e.target.value)
                    clearPreview()
                  }}
                />
                <p className="text-xs text-muted-foreground">
                  Zero or a negative bank balance is allowed.
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="reconcileDate">Balance date (WIB)</Label>
                <Input
                  id="reconcileDate"
                  type="date"
                  value={date}
                  max={todayWib}
                  onChange={(e) => {
                    setDate(e.target.value)
                    clearPreview()
                  }}
                />
                <p className="text-xs text-muted-foreground">Jakarta time. Future dates are blocked.</p>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="reconcileNote">Note (optional)</Label>
              <Input
                id="reconcileNote"
                placeholder="e.g. Matched bank statement"
                maxLength={500}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>

            <Button type="submit" variant="outline" className="w-full" disabled={!canPreview}>
              {previewMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Preview difference
            </Button>

            {preview && (
              <div className="space-y-2 rounded-lg border p-3 text-sm">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-muted-foreground">Recorded balance</span>
                  <span className="tabular-nums">{formatIDR(preview.recordedBalance)}</span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-muted-foreground">Real balance</span>
                  <span className="tabular-nums">{formatIDR(preview.realBalance)}</span>
                </div>
                <div className="flex items-center justify-between gap-3 border-t pt-2 font-semibold">
                  <span>Difference</span>
                  <span className="tabular-nums">
                    {preview.hasDifference
                      ? `${preview.difference > 0 ? "+" : ""}${formatIDR(preview.difference)}`
                      : formatIDR(0)}
                  </span>
                </div>
                {!preview.hasDifference && (
                  <p className="text-xs text-muted-foreground">
                    No adjustment is needed. The real balance matches the recorded balance.
                  </p>
                )}
              </div>
            )}

            {error && (
              <div className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
                {error}
              </div>
            )}

            <Button
              type="button"
              className="w-full"
              disabled={!canConfirm}
              onClick={() => confirmMutation.mutate()}
            >
              {confirmMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Record adjustment
            </Button>
          </form>
        )}

        <div className="space-y-2 border-t pt-4">
          <h3 className="text-sm font-medium">Adjustment history</h3>
          {historyQuery.isLoading ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading adjustments…
            </p>
          ) : historyQuery.isError ? (
            <p className="text-sm text-destructive">
              {historyQuery.error instanceof Error
                ? historyQuery.error.message
                : "Failed to load adjustments"}
            </p>
          ) : adjustments.length === 0 ? (
            <p className="text-sm text-muted-foreground">No adjustments yet.</p>
          ) : (
            <div className="space-y-2">
              {adjustments.map((adjustment) => (
                <div
                  key={adjustment.id}
                  className="flex items-start justify-between gap-3 rounded-lg border p-3"
                >
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-medium">
                      {formatDate(adjustment.date, { timeZone: JAKARTA_TIME_ZONE })}
                      <span className="ml-2 font-semibold tabular-nums">
                        {adjustment.amount > 0 ? "+" : ""}
                        {formatIDR(adjustment.amount)}
                      </span>
                    </p>
                    {adjustment.recordedBalance !== null && adjustment.realBalance !== null && (
                      <p className="text-xs text-muted-foreground">
                        {formatIDR(adjustment.recordedBalance)} → {formatIDR(adjustment.realBalance)}
                      </p>
                    )}
                    {adjustment.note && (
                      <p className="text-xs text-muted-foreground break-words">{adjustment.note}</p>
                    )}
                  </div>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    disabled={wallet.archived || deleteMutation.isPending}
                    title={
                      wallet.archived
                        ? "Archived wallets keep their zero balance"
                        : "Delete adjustment"
                    }
                    aria-label="Delete adjustment"
                    onClick={async () => {
                      if (
                        await confirmDialog({
                          title: "Delete this adjustment?",
                          description: "The wallet balance will go back to what the records show.",
                        })
                      ) {
                        deleteMutation.mutate(adjustment.id)
                      }
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-red-500" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
