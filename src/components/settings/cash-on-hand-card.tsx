"use client"

import { useEffect, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Loader2, Save, Wallet } from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { toast } from "sonner"
import { apiGet } from "@/lib/api-get"
import { apiMutate, isQueuedResult } from "@/lib/api-mutate"
import { formatIDR } from "@/lib/utils"

interface CashSettings {
  openingCashBalance: number
}

/**
 * Cash that existed before tracking began.
 *
 * Cash on Hand is derived: opening balance + all recorded income − expenses −
 * net money moved into savings, gold, and stocks. Without an opening balance a
 * user who starts tracking mid-stream (or enters an already-owned asset) sees a
 * cash figure that starts at zero or goes negative. This setting only affects
 * the cash figure — cash is never part of net wealth.
 */
export function CashOnHandCard() {
  const queryClient = useQueryClient()

  const { data } = useQuery<CashSettings>({
    queryKey: ["cash-settings"],
    queryFn: () => apiGet<CashSettings>("/api/user/cash-settings"),
  })

  const [opening, setOpening] = useState("0")
  const [saved, setSaved] = useState<number | null>(null)

  useEffect(() => {
    if (data) {
      setOpening(String(data.openingCashBalance))
      setSaved(data.openingCashBalance)
    }
  }, [data])

  const parsed = Number(opening)
  const isValid = opening.trim() !== "" && Number.isInteger(parsed) && parsed >= 0
  const dirty = saved != null && isValid && parsed !== saved

  const saveMutation = useMutation({
    mutationFn: (openingCashBalance: number) =>
      apiMutate("/api/user/cash-settings", {
        method: "PATCH",
        body: { openingCashBalance },
      }),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["cash-settings"] })
      queryClient.invalidateQueries({ queryKey: ["dashboard"] })
      toast[isQueuedResult(result) ? "info" : "success"](
        isQueuedResult(result)
          ? "Saved offline — will sync when you reconnect"
          : "Opening cash balance updated",
      )
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : "Failed to update cash settings"),
  })

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Wallet className="h-5 w-5" />
          Cash on Hand
        </CardTitle>
        <CardDescription>
          Cash you already had when you started tracking. It is added to your recorded cash flow to
          give the dashboard&apos;s Cash on Hand figure.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="openingCashBalance">Opening cash balance</Label>
          <Input
            id="openingCashBalance"
            type="number"
            inputMode="numeric"
            min={0}
            step={1}
            value={opening}
            onChange={(e) => setOpening(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            {isValid
              ? `Cash on Hand starts from ${formatIDR(parsed)} before recorded income and expenses.`
              : "Enter a whole number of rupiah, zero or more."}
          </p>
        </div>

        <div className="rounded-lg bg-muted p-3 text-xs text-muted-foreground">
          Cash on Hand = opening balance + recorded income − expenses − money moved into savings,
          gold, and stocks. Cash is not counted toward net wealth.
        </div>

        <Button
          size="sm"
          onClick={() => saveMutation.mutate(parsed)}
          disabled={!dirty || saveMutation.isPending}
        >
          {saveMutation.isPending ? (
            <Loader2 className="h-4 w-4 animate-spin mr-1" />
          ) : (
            <Save className="h-4 w-4 mr-1" />
          )}
          Save Cash Settings
        </Button>
      </CardContent>
    </Card>
  )
}
