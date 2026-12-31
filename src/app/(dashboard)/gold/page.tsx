"use client"

import { useState, useMemo, useRef, useEffect } from "react"
import { useForm, Controller } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "zod"
import { goldFormSchema } from "@/lib/validation"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import {
  Plus,
  CircleDollarSign,
  Trash2,
  Edit2,
  Loader2,
  RefreshCw,
  Search,
  Filter,
} from "lucide-react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { confirmDialog } from "@/components/ui/confirm-dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { formatIDR, formatDate, type PaginatedResponse } from "@/lib/utils"
import { Pagination } from "@/components/ui/pagination"
import { FormError, fieldErrorProps } from "@/components/ui/form-error"
import { apiGet } from "@/lib/api-get"
import { toast } from "sonner"
import { apiMutate, isQueuedResult } from "@/lib/api-mutate"
import { parseAddShortcutSearch } from "@/lib/wallet-shortcuts"

interface GoldDeposit {
  id: string
  type: string
  weightGram: number
  pricePerGram: number
  totalAmount: number
  date: string
  notes: string | null
  alreadyOwned: boolean
  walletId: string | null
  walletName?: string | null
  linkedTransactionId?: string | null
}

type GoldFormData = z.infer<typeof goldFormSchema>

type GoldPayload = {
  type: "BUY" | "SELL"
  weightGram: number
  pricePerGram: number
  totalAmount: number
  date: string
  alreadyOwned: boolean
  walletId?: string | null
  notes?: string
}

const GOLD_TYPES = ["BUY", "SELL"] as const

export default function GoldPage() {
  const queryClient = useQueryClient()
  const [searchInput, setSearchInput] = useState("")
  const [debouncedSearch, setDebouncedSearch] = useState("")
  const [typeFilter, setTypeFilter] = useState<string>("ALL")
  const [page, setPage] = useState(1)
  const [isDialogOpen, setIsDialogOpen] = useState(false)
  const [editing, setEditing] = useState<GoldDeposit | null>(null)
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (typeof window === "undefined") return
    const shortcut = parseAddShortcutSearch(window.location.search)
    if (!shortcut.open) return
    if (shortcut.type) setValue("type", shortcut.type)
    if (shortcut.walletId) setValue("walletId", shortcut.walletId)
    setIsDialogOpen(true)
    const params = new URLSearchParams(window.location.search)
    params.delete("add")
    params.delete("walletId")
    params.delete("type")
    const query = params.toString()
    window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}`)
    // setValue/setIsDialogOpen are stable; run once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Debounce search input (300ms) before sending to server
  useEffect(() => {
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current)
    searchTimerRef.current = setTimeout(() => {
      setDebouncedSearch(searchInput)
      setPage(1)
    }, 300)
    return () => {
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current)
    }
  }, [searchInput])

  const {
    register,
    handleSubmit: formSubmit,
    control,
    reset,
    setValue,
    watch,
    formState: { errors },
  } = useForm<GoldFormData>({
    resolver: zodResolver(goldFormSchema),
    defaultValues: {
      type: "BUY",
      weight: "",
      price: "",
      date: new Date().toISOString().split("T")[0],
      alreadyOwned: false,
      walletId: "",
      notes: "",
    },
  })

  const { data: walletsData } = useQuery<{
    wallets: Array<{ id: string; name: string; archived: boolean }>
  }>({
    queryKey: ["wallets"],
    queryFn: () =>
      apiGet<{ wallets: Array<{ id: string; name: string; archived: boolean }> }>("/api/wallets"),
  })
  const wallets = walletsData?.wallets ?? []

  const formWeight = watch("weight")
  const formPrice = watch("price")
  const formAlreadyOwned = watch("alreadyOwned")

  const { data: depositsData, isLoading } = useQuery({
    queryKey: ["gold", page, debouncedSearch, typeFilter],
    queryFn: async () => {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: "25",
      })
      if (debouncedSearch) params.set("search", debouncedSearch)
      if (typeFilter !== "ALL") params.set("type", typeFilter)
      return apiGet<PaginatedResponse<GoldDeposit>>(`/api/gold?${params}`)
    },
  })

  const deposits = useMemo(() => depositsData?.data ?? [], [depositsData])
  const pagination = depositsData?.pagination
  const summary = depositsData?.summary as
    { totalWeight: number; totalInvested: number } | undefined

  const { data: livePrice, isLoading: priceLoading } = useQuery<{
    pricePerGramIdr: number
    pricePerOunceIdr: number
    pricePerOunceUsd: number
    usdIdrRate: number
    updatedAt: string
  }>({
    queryKey: ["gold-price"],
    queryFn: async () => {
      const res = await fetch("/api/gold/price")
      if (!res.ok) throw new Error("Failed to fetch gold price")
      return res.json()
    },
    refetchInterval: 5 * 60 * 1000,
  })

  const createMutation = useMutation({
    mutationFn: async (data: GoldPayload) => apiMutate("/api/gold", { method: "POST", body: data }),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["gold"] })
      queryClient.invalidateQueries({ queryKey: ["wallets"] })
      queryClient.invalidateQueries({ queryKey: ["dashboard"] })
      toast[isQueuedResult(result) ? "info" : "success"](
        isQueuedResult(result)
          ? "Saved offline — will sync when you reconnect"
          : "Gold record added",
      )
      resetForm()
    },
    onError: (err) => toast.error(err.message || "Failed to add gold record"),
  })

  const updateMutation = useMutation({
    mutationFn: async (data: GoldPayload & { id: string }) =>
      apiMutate(`/api/gold/${data.id}`, { method: "PATCH", body: data }),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["gold"] })
      queryClient.invalidateQueries({ queryKey: ["wallets"] })
      queryClient.invalidateQueries({ queryKey: ["dashboard"] })
      toast[isQueuedResult(result) ? "info" : "success"](
        isQueuedResult(result)
          ? "Saved offline — will sync when you reconnect"
          : "Gold record updated",
      )
      resetForm()
    },
    onError: (err) => toast.error(err.message || "Failed to update gold record"),
  })

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => apiMutate(`/api/gold/${id}`, { method: "DELETE" }),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["gold"] })
      queryClient.invalidateQueries({ queryKey: ["wallets"] })
      queryClient.invalidateQueries({ queryKey: ["dashboard"] })
      toast[isQueuedResult(result) ? "info" : "success"](
        isQueuedResult(result)
          ? "Deleted offline — will sync when you reconnect"
          : "Gold record deleted",
      )
    },
    onError: (err) => toast.error(err.message || "Failed to delete gold record"),
  })

  function resetForm() {
    setEditing(null)
    reset({
      type: "BUY",
      weight: "",
      price: "",
      date: new Date().toISOString().split("T")[0],
      alreadyOwned: false,
      walletId: "",
      notes: "",
    })
    setIsDialogOpen(false)
  }

  function openEdit(deposit: GoldDeposit) {
    setEditing(deposit)
    reset({
      type: deposit.type as "BUY" | "SELL",
      weight: deposit.weightGram.toString(),
      price: deposit.pricePerGram.toString(),
      date: new Date(deposit.date).toISOString().split("T")[0],
      alreadyOwned: deposit.alreadyOwned,
      walletId: deposit.walletId ?? "",
      notes: deposit.notes ?? "",
    })
    setIsDialogOpen(true)
  }

  function onFormSubmit(data: GoldFormData) {
    const weight = parseFloat(data.weight)
    const price = parseFloat(data.price)
    const payload = {
      type: data.type,
      weightGram: weight,
      pricePerGram: price,
      totalAmount: weight * price,
      date: new Date(data.date).toISOString(),
      alreadyOwned: data.alreadyOwned ?? false,
      walletId: data.alreadyOwned ? null : data.walletId || null,
      notes: data.notes || undefined,
    }

    if (editing) {
      updateMutation.mutate({ id: editing.id, ...payload })
    } else {
      createMutation.mutate(payload)
    }
  }

  const sorted = useMemo(
    () => deposits.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()),
    [deposits],
  )

  const totalGoldWeight = summary?.totalWeight ?? 0
  const totalGoldInvested = summary?.totalInvested ?? 0

  const currentValue = useMemo(() => {
    if (!livePrice) return null
    return totalGoldWeight * livePrice.pricePerGramIdr
  }, [totalGoldWeight, livePrice])

  const unrealizedPnl = useMemo(() => {
    if (currentValue == null) return null
    return currentValue - totalGoldInvested
  }, [currentValue, totalGoldInvested])

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Gold Deposits</h1>
          <p className="text-sm text-muted-foreground">Track your gold investments</p>
        </div>
        <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
          <DialogTrigger asChild>
            <Button
              size="sm"
              onClick={() => {
                setEditing(null)
                reset({
                  type: "BUY",
                  weight: "",
                  price: livePrice ? livePrice.pricePerGramIdr.toString() : "",
                  date: new Date().toISOString().split("T")[0],
                  alreadyOwned: false,
                  walletId: "",
                  notes: "",
                })
              }}
              className="w-full sm:w-auto"
            >
              <Plus className="h-4 w-4 mr-1" />
              Record Gold
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{editing ? "Edit Gold Record" : "Record Gold Transaction"}</DialogTitle>
            </DialogHeader>
            <form onSubmit={formSubmit(onFormSubmit)} className="space-y-4">
              <div className="space-y-2">
                <Label>Type</Label>
                <Controller
                  name="type"
                  control={control}
                  render={({ field }) => (
                    <div className="flex gap-2">
                      {GOLD_TYPES.map((t) => (
                        <Button
                          key={t}
                          type="button"
                          variant={field.value === t ? "default" : "outline"}
                          size="sm"
                          onClick={() => field.onChange(t)}
                          className="flex-1"
                        >
                          {t === "BUY" ? "Buy" : "Sell"}
                        </Button>
                      ))}
                    </div>
                  )}
                />
                <FormError errors={errors} name="type" />
              </div>

              <div className="space-y-2">
                <Label htmlFor="weight">Weight (grams)</Label>
                <Input
                  id="weight"
                  step={0.01}
                  type="number"
                  min="0"
                  placeholder="10.00"
                  {...fieldErrorProps(errors, "weight")}
                  {...register("weight", { required: true })}
                />
                <FormError errors={errors} name="weight" />
              </div>

              <div className="space-y-2">
                <Label htmlFor="price">Price per Gram (Rp)</Label>
                <Input
                  id="price"
                  type="number"
                  min="0"
                  placeholder="1000000"
                  {...fieldErrorProps(errors, "price")}
                  {...register("price", { required: true })}
                />
                <FormError errors={errors} name="price" />
              </div>

              {formWeight && formPrice && (
                <div className="rounded-lg bg-muted p-3 text-sm">
                  <span className="text-muted-foreground">Total: </span>
                  <span className="font-semibold">
                    {formatIDR(parseFloat(formWeight) * parseFloat(formPrice))}
                  </span>
                </div>
              )}

              <div className="space-y-2">
                <Label htmlFor="date">Date</Label>
                <Input
                  id="date"
                  type="date"
                  {...fieldErrorProps(errors, "date")}
                  {...register("date", { required: true })}
                />
                <FormError errors={errors} name="date" />
              </div>

              {!formAlreadyOwned && (
                <div className="space-y-2">
                  <Label>Wallet</Label>
                  <Controller
                    name="walletId"
                    control={control}
                    render={({ field }) => (
                      <Select value={field.value ?? ""} onValueChange={field.onChange}>
                        <SelectTrigger>
                          <SelectValue placeholder="Select wallet" />
                        </SelectTrigger>
                        <SelectContent>
                          {wallets.map((w) => (
                            <SelectItem
                              key={w.id}
                              value={w.id}
                              disabled={w.archived && w.id !== field.value}
                            >
                              {w.name}
                              {w.archived ? " (archived)" : ""}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                </div>
              )}

              <div className="space-y-2">
                <Label htmlFor="notes">Notes (optional)</Label>
                <Input id="notes" placeholder="e.g., Antam 10g" {...register("notes")} />
              </div>

              <Controller
                name="alreadyOwned"
                control={control}
                render={({ field }) => (
                  <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
                    <div className="space-y-0.5">
                      <Label htmlFor="alreadyOwned" className="text-sm font-medium">
                        Already owned
                      </Label>
                      <p className="text-xs text-muted-foreground">
                        Gold you held before you started tracking. It is excluded from your cash
                        balance.
                      </p>
                    </div>
                    <Switch
                      id="alreadyOwned"
                      checked={field.value ?? false}
                      onCheckedChange={field.onChange}
                    />
                  </div>
                )}
              />

              <Button
                type="submit"
                className="w-full"
                disabled={createMutation.isPending || updateMutation.isPending}
              >
                {(createMutation.isPending || updateMutation.isPending) && (
                  <Loader2 className="h-4 w-4 animate-spin mr-1" />
                )}
                {editing ? "Update" : "Add"} Gold Record
              </Button>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Total Gold</CardTitle>
            <CircleDollarSign className="h-4 w-4 text-amber-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{totalGoldWeight.toFixed(2)}g</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Total Invested</CardTitle>
            <CircleDollarSign className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{formatIDR(totalGoldInvested)}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Live Market Price</CardTitle>
            <button
              onClick={() => queryClient.invalidateQueries({ queryKey: ["gold-price"] })}
              className="text-muted-foreground hover:text-foreground transition-colors"
            >
              <RefreshCw className={`h-4 w-4 ${priceLoading ? "animate-spin" : ""}`} />
            </button>
          </CardHeader>
          <CardContent>
            {livePrice ? (
              <>
                <div className="text-2xl font-bold">{formatIDR(livePrice.pricePerGramIdr)}</div>
                <p className="text-xs text-muted-foreground mt-1">
                  {formatIDR(livePrice.pricePerOunceIdr ?? 0)}/oz
                </p>
              </>
            ) : (
              <Skeleton className="h-8 w-32" />
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Avg Price/Gram</CardTitle>
            <CircleDollarSign className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {totalGoldWeight > 0 ? formatIDR(totalGoldInvested / totalGoldWeight) : formatIDR(0)}
            </div>
          </CardContent>
        </Card>
        {currentValue != null && (
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium">Current Value</CardTitle>
              <CircleDollarSign
                className={`h-4 w-4 ${unrealizedPnl != null && unrealizedPnl >= 0 ? "text-emerald-500" : "text-red-500"}`}
              />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{formatIDR(currentValue)}</div>
              {unrealizedPnl != null && (
                <p
                  className={`text-xs mt-1 ${unrealizedPnl >= 0 ? "text-emerald-500" : "text-red-500"}`}
                >
                  {unrealizedPnl >= 0 ? "+" : ""}
                  {formatIDR(unrealizedPnl)} (
                  {totalGoldInvested > 0
                    ? ((unrealizedPnl / totalGoldInvested) * 100).toFixed(1)
                    : "0.0"}
                  %)
                </p>
              )}
            </CardContent>
          </Card>
        )}
      </div>

      {/* Search & Type Filter */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3">
        <div className="relative w-full sm:flex-1 sm:max-w-sm">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search notes..."
            className="pl-9"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
        </div>
        <Select
          value={typeFilter}
          onValueChange={(v) => {
            setTypeFilter(v)
            setPage(1)
          }}
        >
          <SelectTrigger className="w-full sm:w-36">
            <Filter className="h-4 w-4 mr-1" />
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All</SelectItem>
            <SelectItem value="BUY">Buy</SelectItem>
            <SelectItem value="SELL">Sell</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Gold Records */}
      <Card>
        <CardHeader>
          <CardTitle>Transaction History</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {isLoading ? (
            Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-16 w-full" />)
          ) : sorted.length === 0 ? (
            <div className="text-center py-8">
              <p className="text-sm text-muted-foreground">
                {debouncedSearch || typeFilter !== "ALL"
                  ? "No records match your filters."
                  : "No gold records yet. Start tracking your gold!"}
              </p>
            </div>
          ) : (
            sorted.map((d) => (
              <div
                key={d.id}
                className="flex items-start sm:items-center justify-between rounded-lg border p-3 sm:p-4 hover:bg-muted/50 transition-colors group gap-2"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div
                    className={`flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-full ${
                      d.type === "BUY"
                        ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                        : "bg-red-500/10 text-red-600 dark:text-red-400"
                    }`}
                  >
                    <CircleDollarSign className="h-4 w-4 sm:h-5 sm:w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="text-sm font-medium truncate">
                        {d.type === "BUY" ? "Bought" : "Sold"} {d.weightGram.toFixed(2)}g
                      </p>
                      <Badge
                        variant={d.type === "BUY" ? "profit" : "loss"}
                        className="text-[10px] leading-none shrink-0"
                      >
                        {d.type}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5 truncate">
                      @ {formatIDR(d.pricePerGram)}/g &bull; {formatDate(d.date)}
                      {d.notes && ` • ${d.notes}`}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <div className="text-right shrink-0">
                    <p className="text-xs sm:text-sm font-semibold">{formatIDR(d.totalAmount)}</p>
                  </div>
                  <div className="flex gap-0.5 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => openEdit(d)}
                      className="min-w-9 min-h-9"
                      aria-label="Edit gold record"
                    >
                      <Edit2 className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      onClick={async () => {
                        if (
                          await confirmDialog(
                            d.linkedTransactionId
                              ? {
                                  title: "Delete this gold record and linked transaction?",
                                  description: "This also deletes the linked transaction.",
                                }
                              : { title: "Delete this gold record?" },
                          )
                        ) {
                          deleteMutation.mutate(d.id)
                        }
                      }}
                      className="min-w-9 min-h-9"
                      aria-label="Delete gold record"
                    >
                      <Trash2 className="h-3.5 w-3.5 text-red-500" />
                    </Button>
                  </div>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {/* Pagination */}
      {pagination && <Pagination pagination={pagination} page={page} onPageChange={setPage} />}
    </div>
  )
}
