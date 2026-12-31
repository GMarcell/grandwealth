"use client"

import { useState, useMemo, useEffect, useRef, useCallback } from "react"
import { useForm, Controller } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "zod"
import { stockFormSchema } from "@/lib/validation"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import {
  Plus,
  TrendingUp,
  Trash2,
  Edit2,
  Loader2,
  Search,
  RefreshCw,
  Check,
  ChevronsUpDown,
  X,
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
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import { formatIDR, formatDate, cn, type PaginatedResponse } from "@/lib/utils"
import { Pagination } from "@/components/ui/pagination"
import { FormError, fieldErrorProps } from "@/components/ui/form-error"
import { apiGet } from "@/lib/api-get"
import { DividendsPanel } from "@/components/stocks/dividends-panel"
import { toast } from "sonner"
import { apiMutate, isQueuedResult } from "@/lib/api-mutate"
import { parseAddShortcutSearch } from "@/lib/wallet-shortcuts"

interface Stock {
  id: string
  symbol: string
  name: string
  quantity: number
  buyPrice: number
  currentPrice: number | null
  lastPriceUpdated: string | null
  date: string
  notes: string | null
  alreadyOwned: boolean
  walletId: string | null
  walletName?: string | null
  linkedTransactionId?: string | null
}

interface StockSale {
  id: string
  symbol: string
  name: string
  lots: number
  pricePerLot: number
  proceeds: number
  date: string
  notes: string | null
  walletId: string
  walletName: string | null
  linkedTransactionId?: string | null
}

interface StockHolding {
  symbol: string
  name: string
  heldLots: number
  averageCostPerLot: number
  marketValue: number
}

interface StocksSummary {
  totalHeldLots: number
  totalCostBasis: number
  totalMarketValue: number
  totalRealizedGain: number
}

type StockFormData = z.infer<typeof stockFormSchema>

type StockPayload = {
  symbol: string
  name: string
  quantity: number
  buyPrice: number
  date: string
  alreadyOwned: boolean
  walletId?: string | null
  notes?: string
}

export default function StocksPage() {
  const queryClient = useQueryClient()
  const [searchInput, setSearchInput] = useState("")
  const [debouncedSearch, setDebouncedSearch] = useState("")
  const [page, setPage] = useState(1)
  const listSearchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [isDialogOpen, setIsDialogOpen] = useState(false)

  useEffect(() => {
    if (typeof window === "undefined") return
    const shortcut = parseAddShortcutSearch(window.location.search)
    if (!shortcut.open) return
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
  const [editing, setEditing] = useState<Stock | null>(null)

  // Stock search combobox state
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState("")
  const [searchResults, setSearchResults] = useState<
    Array<{ symbol: string; name: string; exchange: string }>
  >([])
  const [searchLoading, setSearchLoading] = useState(false)
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const {
    register,
    handleSubmit: formSubmit,
    control,
    reset,
    watch,
    setValue,
    formState: { errors },
  } = useForm<StockFormData>({
    resolver: zodResolver(stockFormSchema),
    defaultValues: {
      symbol: "",
      name: "",
      quantity: "",
      buyPrice: "",
      date: new Date().toISOString().split("T")[0],
      alreadyOwned: false,
      walletId: "",
      notes: "",
    },
  })

  const formQuantity = watch("quantity")
  const formBuyPrice = watch("buyPrice")
  const formAlreadyOwned = watch("alreadyOwned")

  // Debounced stock search via Yahoo Finance API
  const doSearch = useCallback(async (q: string) => {
    if (q.length < 2) {
      setSearchResults([])
      setSearchLoading(false)
      return
    }
    setSearchLoading(true)
    try {
      const res = await fetch(`/api/stocks/search?q=${encodeURIComponent(q)}`)
      if (res.ok) {
        const data = await res.json()
        setSearchResults(data.results ?? [])
      }
    } catch {
      // Silently handle
    } finally {
      setSearchLoading(false)
    }
  }, [])

  // Debounce effect
  useEffect(() => {
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current)
    searchTimerRef.current = setTimeout(() => doSearch(searchQuery), 350)
    return () => {
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current)
    }
  }, [searchQuery, doSearch])

  // Reset search when dialog closes
  useEffect(() => {
    if (!isDialogOpen) {
      setSearchQuery("")
      setSearchResults([])
      setSearchOpen(false)
    }
  }, [isDialogOpen])

  // Debounce list search input (300ms) before sending to server
  useEffect(() => {
    if (listSearchTimerRef.current) clearTimeout(listSearchTimerRef.current)
    listSearchTimerRef.current = setTimeout(() => {
      setDebouncedSearch(searchInput)
      setPage(1)
    }, 300)
    return () => {
      if (listSearchTimerRef.current) clearTimeout(listSearchTimerRef.current)
    }
  }, [searchInput])

  const { data: stocksData, isLoading } = useQuery({
    queryKey: ["stocks", page, debouncedSearch],
    queryFn: async () => {
      const params = new URLSearchParams({ page: String(page), pageSize: "25" })
      if (debouncedSearch) params.set("search", debouncedSearch)
      return apiGet<PaginatedResponse<Stock>>(`/api/stocks?${params}`)
    },
  })

  const stocks = useMemo(() => stocksData?.data ?? [], [stocksData])
  const pagination = stocksData?.pagination
  const holdings = (stocksData as { holdings?: StockHolding[] } | undefined)?.holdings ?? []
  const summary = (stocksData as { summary?: StocksSummary } | undefined)?.summary

  const { data: walletsData } = useQuery<{
    wallets: Array<{ id: string; name: string; archived: boolean }>
  }>({
    queryKey: ["wallets"],
    queryFn: () =>
      apiGet<{ wallets: Array<{ id: string; name: string; archived: boolean }> }>("/api/wallets"),
  })
  const wallets = walletsData?.wallets ?? []

  const { data: salesData } = useQuery<{ data: StockSale[] }>({
    queryKey: ["stock-sales"],
    queryFn: () => apiGet<{ data: StockSale[] }>("/api/stocks/sales"),
  })
  const sales = salesData?.data ?? []

  // Stock sale dialog state
  const [saleDialogOpen, setSaleDialogOpen] = useState(false)
  const [editingSale, setEditingSale] = useState<StockSale | null>(null)
  const [saleForm, setSaleForm] = useState({
    symbol: "",
    lots: "",
    pricePerLot: "",
    walletId: "",
    date: new Date().toISOString().split("T")[0],
    notes: "",
  })
  const [saleError, setSaleError] = useState("")

  function invalidateStocks() {
    queryClient.invalidateQueries({ queryKey: ["stocks"] })
    queryClient.invalidateQueries({ queryKey: ["stock-sales"] })
    queryClient.invalidateQueries({ queryKey: ["dividends"] })
    queryClient.invalidateQueries({ queryKey: ["wallets"] })
    queryClient.invalidateQueries({ queryKey: ["dashboard"] })
  }

  function openCreateSale() {
    setEditingSale(null)
    setSaleForm({
      symbol: holdings.find((h) => h.heldLots > 0)?.symbol ?? "",
      lots: "",
      pricePerLot: "",
      walletId: wallets.find((w) => !w.archived)?.id ?? "",
      date: new Date().toISOString().split("T")[0],
      notes: "",
    })
    setSaleError("")
    setSaleDialogOpen(true)
  }

  function openEditSale(sale: StockSale) {
    setEditingSale(sale)
    setSaleForm({
      symbol: sale.symbol,
      lots: String(sale.lots),
      pricePerLot: String(sale.pricePerLot),
      walletId: sale.walletId,
      date: new Date(sale.date).toISOString().split("T")[0],
      notes: sale.notes ?? "",
    })
    setSaleError("")
    setSaleDialogOpen(true)
  }

  const saveSaleMutation = useMutation({
    mutationFn: async () => {
      const lots = Number(saleForm.lots)
      const pricePerLot = Number(saleForm.pricePerLot)
      if (!saleForm.symbol) throw new Error("Choose a stock symbol")
      if (!Number.isInteger(lots) || lots <= 0) throw new Error("Enter a whole number of lots")
      if (!Number.isFinite(pricePerLot) || pricePerLot <= 0)
        throw new Error("Enter a positive sale price")
      if (!saleForm.walletId) throw new Error("Choose a wallet")
      const payload = {
        symbol: saleForm.symbol.toUpperCase(),
        lots,
        pricePerLot,
        walletId: saleForm.walletId,
        date: new Date(saleForm.date).toISOString(),
        notes: saleForm.notes || undefined,
      }
      return apiMutate(editingSale ? `/api/stocks/sales/${editingSale.id}` : "/api/stocks/sales", {
        method: editingSale ? "PATCH" : "POST",
        body: payload,
      })
    },
    onSuccess: (result) => {
      invalidateStocks()
      toast[isQueuedResult(result) ? "info" : "success"](
        isQueuedResult(result)
          ? "Saved offline — will sync when you reconnect"
          : editingSale
            ? "Sale updated"
            : "Sale recorded",
      )
      setSaleDialogOpen(false)
    },
    onError: (err) => setSaleError(err instanceof Error ? err.message : "Failed to save sale"),
  })

  const deleteSaleMutation = useMutation({
    mutationFn: (id: string) => apiMutate(`/api/stocks/sales/${id}`, { method: "DELETE" }),
    onSuccess: (result) => {
      invalidateStocks()
      toast[isQueuedResult(result) ? "info" : "success"](
        isQueuedResult(result) ? "Deleted offline — will sync when you reconnect" : "Sale deleted",
      )
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to delete sale"),
  })

  const createMutation = useMutation({
    mutationFn: async (data: StockPayload) =>
      apiMutate("/api/stocks", { method: "POST", body: data }),
    onSuccess: (result) => {
      invalidateStocks()
      toast[isQueuedResult(result) ? "info" : "success"](
        isQueuedResult(result) ? "Saved offline — will sync when you reconnect" : "Stock added",
      )
      resetForm()
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to add stock"),
  })

  const updateMutation = useMutation({
    mutationFn: async (data: StockPayload & { id: string }) =>
      apiMutate(`/api/stocks/${data.id}`, { method: "PATCH", body: data }),
    onSuccess: (result) => {
      invalidateStocks()
      toast[isQueuedResult(result) ? "info" : "success"](
        isQueuedResult(result) ? "Saved offline — will sync when you reconnect" : "Stock updated",
      )
      resetForm()
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to update stock"),
  })

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => apiMutate(`/api/stocks/${id}`, { method: "DELETE" }),
    onSuccess: (result) => {
      invalidateStocks()
      toast[isQueuedResult(result) ? "info" : "success"](
        isQueuedResult(result) ? "Deleted offline — will sync when you reconnect" : "Stock deleted",
      )
    },
    onError: () => toast.error("Failed to delete stock"),
  })

  const refreshPricesMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/stocks/update-prices", { method: "POST" })
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: "Failed to refresh prices" }))
        throw new Error(err.error || "Failed to refresh prices")
      }
      return res.json()
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["stocks"] })
      queryClient.invalidateQueries({ queryKey: ["dashboard"] })
      if (data?.warning) {
        toast.warning(data.warning, { duration: 8000 })
      } else {
        toast.success("Stock prices refreshed")
      }
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to refresh prices"),
  })

  function resetForm() {
    setEditing(null)
    reset({
      symbol: "",
      name: "",
      quantity: "",
      buyPrice: "",
      date: new Date().toISOString().split("T")[0],
      alreadyOwned: false,
      walletId: "",
      notes: "",
    })
    setSearchQuery("")
    setSearchResults([])
    setIsDialogOpen(false)
  }

  function openEdit(stock: Stock) {
    setEditing(stock)
    reset({
      symbol: stock.symbol,
      name: stock.name,
      quantity: stock.quantity.toString(),
      buyPrice: stock.buyPrice.toString(),
      date: new Date(stock.date).toISOString().split("T")[0],
      alreadyOwned: stock.alreadyOwned,
      walletId: stock.walletId ?? "",
      notes: stock.notes ?? "",
    })
    setIsDialogOpen(true)
  }

  function onFormSubmit(data: StockFormData) {
    const payload = {
      symbol: data.symbol.toUpperCase(),
      name: data.name,
      quantity: parseInt(data.quantity),
      buyPrice: parseFloat(data.buyPrice),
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

  // Server-side search handles filtering, so use stocks directly
  const filtered = stocks

  // Calculate totals
  // 1 lot = 100 shares
  const SHARES_PER_LOT = 100

  const totalInvested = useMemo(
    () => summary?.totalCostBasis ?? stocks.reduce((sum, s) => sum + s.quantity * s.buyPrice, 0),
    [stocks, summary],
  )

  const totalMarketValue = useMemo(
    () =>
      summary?.totalMarketValue ??
      stocks.reduce(
        (sum, s) =>
          sum +
          s.quantity * (s.currentPrice != null ? s.currentPrice * SHARES_PER_LOT : s.buyPrice),
        0,
      ),
    [stocks, summary],
  )

  const totalHeldLots = useMemo(
    () => summary?.totalHeldLots ?? stocks.reduce((sum, s) => sum + s.quantity, 0),
    [stocks, summary],
  )

  const totalPnl = totalMarketValue - totalInvested
  const totalPnlPercent = totalInvested > 0 ? (totalPnl / totalInvested) * 100 : 0

  const stocksWithPrice = useMemo(
    () => stocks.filter((s) => s.currentPrice != null).length,
    [stocks],
  )

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Stocks</h1>
          <p className="text-sm text-muted-foreground">Track your stock portfolio</p>
        </div>
        <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
          <Button
            size="sm"
            variant="outline"
            onClick={() => refreshPricesMutation.mutate()}
            disabled={refreshPricesMutation.isPending}
            className="w-full sm:w-auto"
          >
            <RefreshCw
              className={`h-4 w-4 mr-1 ${refreshPricesMutation.isPending ? "animate-spin" : ""}`}
            />
            Refresh Prices
          </Button>
          <Dialog open={saleDialogOpen} onOpenChange={setSaleDialogOpen}>
            <DialogTrigger asChild>
              <Button
                size="sm"
                variant="outline"
                onClick={openCreateSale}
                disabled={holdings.every((h) => h.heldLots <= 0)}
                className="w-full sm:w-auto"
              >
                <TrendingUp className="h-4 w-4 mr-1 rotate-180" />
                Sell Stock
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>{editingSale ? "Edit Sale" : "Sell Stock"}</DialogTitle>
              </DialogHeader>
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  setSaleError("")
                  saveSaleMutation.mutate()
                }}
                className="space-y-4"
              >
                <div className="space-y-2">
                  <Label htmlFor="saleSymbol">Symbol</Label>
                  <Select
                    value={saleForm.symbol}
                    onValueChange={(v) => setSaleForm((f) => ({ ...f, symbol: v }))}
                  >
                    <SelectTrigger id="saleSymbol" className="w-full">
                      <SelectValue placeholder="Select holding" />
                    </SelectTrigger>
                    <SelectContent>
                      {holdings
                        .filter((h) => h.heldLots > 0 || h.symbol === saleForm.symbol)
                        .map((h) => (
                          <SelectItem key={h.symbol} value={h.symbol}>
                            {h.symbol} — {h.heldLots} lots held
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <Label htmlFor="saleLots">Lots</Label>
                    <Input
                      id="saleLots"
                      type="number"
                      min="1"
                      value={saleForm.lots}
                      onChange={(e) => setSaleForm((f) => ({ ...f, lots: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="salePrice">Price per Lot (Rp)</Label>
                    <Input
                      id="salePrice"
                      type="number"
                      min="0"
                      value={saleForm.pricePerLot}
                      onChange={(e) => setSaleForm((f) => ({ ...f, pricePerLot: e.target.value }))}
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label>Destination Wallet</Label>
                  <Select
                    value={saleForm.walletId}
                    onValueChange={(v) => setSaleForm((f) => ({ ...f, walletId: v }))}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Select wallet" />
                    </SelectTrigger>
                    <SelectContent>
                      {wallets.map((w) => (
                        <SelectItem
                          key={w.id}
                          value={w.id}
                          disabled={w.archived && w.id !== saleForm.walletId}
                        >
                          {w.name}
                          {w.archived ? " (archived)" : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="saleDate">Sale Date</Label>
                  <Input
                    id="saleDate"
                    type="date"
                    value={saleForm.date}
                    onChange={(e) => setSaleForm((f) => ({ ...f, date: e.target.value }))}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="saleNotes">Notes (optional)</Label>
                  <Input
                    id="saleNotes"
                    value={saleForm.notes}
                    onChange={(e) => setSaleForm((f) => ({ ...f, notes: e.target.value }))}
                  />
                </div>
                {saleError && (
                  <div className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
                    {saleError}
                  </div>
                )}
                <Button type="submit" className="w-full" disabled={saveSaleMutation.isPending}>
                  {saveSaleMutation.isPending && <Loader2 className="h-4 w-4 animate-spin mr-1" />}
                  {editingSale ? "Save Changes" : "Record Sale"}
                </Button>
              </form>
            </DialogContent>
          </Dialog>
          <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
            <DialogTrigger asChild>
              <Button size="sm" onClick={() => resetForm()} className="w-full sm:w-auto">
                <Plus className="h-4 w-4 mr-1" />
                Add Stock
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>{editing ? "Edit Stock" : "Add Stock"}</DialogTitle>
              </DialogHeader>
              <form onSubmit={formSubmit(onFormSubmit)} className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <Label htmlFor="symbol">Symbol</Label>
                    <Controller
                      name="symbol"
                      control={control}
                      render={({ field }) => (
                        <Popover open={searchOpen} onOpenChange={setSearchOpen}>
                          <PopoverTrigger asChild>
                            <Button
                              variant="outline"
                              role="combobox"
                              aria-expanded={searchOpen}
                              className={cn(
                                "w-full justify-between overflow-hidden",
                                !field.value && "text-muted-foreground",
                              )}
                            >
                              <span className="truncate">
                                {field.value
                                  ? `${field.value}${watch("name") ? ` — ${watch("name")}` : ""}`
                                  : "Search stock symbol..."}
                              </span>
                              <span className="flex items-center gap-1 shrink-0">
                                {field.value && (
                                  <span
                                    role="button"
                                    tabIndex={0}
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      field.onChange("")
                                      setValue("name", "")
                                    }}
                                    onKeyDown={(e) => {
                                      if (e.key === "Enter" || e.key === " ") {
                                        e.stopPropagation()
                                        field.onChange("")
                                        setValue("name", "")
                                      }
                                    }}
                                    className="text-muted-foreground hover:text-destructive transition-colors"
                                  >
                                    <X className="h-4 w-4" />
                                  </span>
                                )}
                                <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
                              </span>
                            </Button>
                          </PopoverTrigger>
                          <PopoverContent
                            className="w-[var(--radix-popover-trigger-width)] p-0"
                            align="start"
                          >
                            <Command shouldFilter={false}>
                              <CommandInput
                                placeholder="Type company name or symbol..."
                                value={searchQuery}
                                onValueChange={setSearchQuery}
                              />
                              <CommandList>
                                {searchLoading ? (
                                  <div className="flex items-center justify-center py-6">
                                    <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                                  </div>
                                ) : searchQuery.length < 2 ? (
                                  <CommandEmpty>Type at least 2 characters to search.</CommandEmpty>
                                ) : searchResults.length === 0 ? (
                                  <CommandEmpty>No stocks found for "{searchQuery}".</CommandEmpty>
                                ) : (
                                  <CommandGroup>
                                    {searchResults.map((stock) => (
                                      <CommandItem
                                        key={stock.symbol}
                                        value={stock.symbol}
                                        onSelect={() => {
                                          field.onChange(stock.symbol)
                                          setValue("name", stock.name)
                                          setSearchOpen(false)
                                          setSearchQuery("")
                                          setSearchResults([])
                                        }}
                                      >
                                        <Check
                                          className={cn(
                                            "mr-2 h-4 w-4",
                                            field.value === stock.symbol
                                              ? "opacity-100"
                                              : "opacity-0",
                                          )}
                                        />
                                        <div className="flex flex-col">
                                          <div className="flex items-center gap-2">
                                            <span className="font-medium">{stock.symbol}</span>
                                            {stock.exchange && (
                                              <span className="text-[10px] uppercase text-muted-foreground">
                                                {stock.exchange}
                                              </span>
                                            )}
                                          </div>
                                          <span className="text-xs text-muted-foreground truncate max-w-[280px]">
                                            {stock.name}
                                          </span>
                                        </div>
                                      </CommandItem>
                                    ))}
                                  </CommandGroup>
                                )}
                              </CommandList>
                            </Command>
                          </PopoverContent>
                        </Popover>
                      )}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="quantity">Quantity (lots)</Label>
                    <Input
                      id="quantity"
                      type="number"
                      min="1"
                      placeholder="1"
                      className="[appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                      {...fieldErrorProps(errors, "quantity")}
                      {...register("quantity", { required: true })}
                    />
                    <FormError errors={errors} name="quantity" />
                    <p className="text-[10px] text-muted-foreground">1 lot = 100 shares</p>
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="name">Company Name</Label>
                  <Input
                    id="name"
                    placeholder="e.g., Bank Central Asia Tbk."
                    {...fieldErrorProps(errors, "name")}
                    {...register("name", { required: true })}
                  />
                  <FormError errors={errors} name="name" />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="buyPrice">Buy Price per Lot (Rp)</Label>
                  <Input
                    id="buyPrice"
                    type="number"
                    min="0"
                    placeholder="1025000"
                    className="[appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                    {...fieldErrorProps(errors, "buyPrice")}
                    {...register("buyPrice", { required: true })}
                  />
                  <FormError errors={errors} name="buyPrice" />
                </div>

                {formQuantity && formBuyPrice && (
                  <div className="rounded-lg bg-muted p-3 text-sm">
                    <span className="text-muted-foreground">Total Investment: </span>
                    <span className="font-semibold">
                      {formatIDR(parseInt(formQuantity || "0") * parseFloat(formBuyPrice || "0"))}
                    </span>
                    <p className="text-[10px] text-muted-foreground mt-1">
                      {parseInt(formQuantity || "0")} lot ×{" "}
                      {formatIDR(parseFloat(formBuyPrice || "0"))}/lot
                    </p>
                  </div>
                )}

                <div className="space-y-2">
                  <Label htmlFor="date">Purchase Date</Label>
                  <Input
                    id="date"
                    type="date"
                    {...fieldErrorProps(errors, "date")}
                    {...register("date", { required: true })}
                  />
                  <FormError errors={errors} name="date" />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="notes">Notes (optional)</Label>
                  <Input
                    id="notes"
                    placeholder="Any notes about this purchase"
                    {...register("notes")}
                  />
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
                          Shares you held before you started tracking. They are excluded from your
                          wallet balance.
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
                  {editing ? "Update" : "Add"} Stock
                </Button>
              </form>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Total Stocks</CardTitle>
            <TrendingUp className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{pagination?.total ?? stocks.length}</div>
            <p className="text-xs text-muted-foreground mt-1">Different companies</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Total Lots</CardTitle>
            <TrendingUp className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{totalHeldLots.toLocaleString("id-ID")}</div>
            <p className="text-xs text-muted-foreground mt-1">{totalHeldLots * 100} shares</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Total Invested</CardTitle>
            <TrendingUp className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{formatIDR(totalInvested)}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Market Value</CardTitle>
            <TrendingUp
              className={`h-4 w-4 ${totalPnl >= 0 ? "text-emerald-500" : "text-red-500"}`}
            />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{formatIDR(totalMarketValue)}</div>
            <p className={`text-xs mt-1 ${totalPnl >= 0 ? "text-emerald-500" : "text-red-500"}`}>
              {totalPnl >= 0 ? "+" : ""}
              {formatIDR(totalPnl)} ({totalPnlPercent >= 0 ? "+" : ""}
              {totalPnlPercent.toFixed(1)}%)
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Dividend Income */}
      <DividendsPanel />

      {/* Search & Refresh */}
      <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center justify-between">
        <div className="relative w-full sm:max-w-sm">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search by symbol or name..."
            className="pl-9"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
        </div>
        <p className="text-xs text-muted-foreground">
          {stocksWithPrice > 0
            ? `${stocksWithPrice}/${stocks.length} stocks have live prices`
            : 'Click "Refresh Prices" to get live data'}
        </p>
      </div>

      {/* Stocks List */}
      <Card>
        <CardContent className="p-4 space-y-2">
          {isLoading ? (
            Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-20 w-full" />)
          ) : filtered.length === 0 ? (
            <div className="text-center py-8">
              <p className="text-sm text-muted-foreground">
                {debouncedSearch
                  ? "No stocks match your search."
                  : "No stocks yet. Add your first stock!"}
              </p>
            </div>
          ) : (
            filtered.map((s) => {
              const shares = s.quantity * SHARES_PER_LOT
              const totalCost = s.quantity * s.buyPrice
              // currentPrice from Yahoo is per share, convert to per lot
              const currentPricePerLot =
                s.currentPrice != null ? s.currentPrice * SHARES_PER_LOT : null
              const marketValue =
                currentPricePerLot != null ? s.quantity * currentPricePerLot : null
              const pnl = marketValue != null ? marketValue - totalCost : null
              const pnlPercent = pnl != null && totalCost > 0 ? (pnl / totalCost) * 100 : null

              return (
                <div
                  key={s.id}
                  className="rounded-lg border p-3 hover:bg-muted/50 transition-colors group"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400">
                        <TrendingUp className="h-4 w-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <p className="text-sm font-semibold">{s.symbol}</p>
                          <Badge variant="secondary" className="text-[10px] leading-none shrink-0">
                            {s.quantity} {s.quantity === 1 ? "lot" : "lots"}
                          </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5 truncate">
                          {shares.toLocaleString("id-ID")} shares &bull; {s.name} &bull;{" "}
                          {formatDate(s.date)}
                          {s.notes && ` • ${s.notes}`}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <div className="text-right">
                        {currentPricePerLot != null ? (
                          <p className="text-xs font-medium">{formatIDR(s.currentPrice!)}</p>
                        ) : (
                          <p className="text-xs text-muted-foreground">—</p>
                        )}
                      </div>
                      <div className="text-right">
                        {pnl != null ? (
                          <p
                            className={`text-xs font-semibold ${pnl >= 0 ? "text-emerald-500" : "text-red-500"}`}
                          >
                            {formatIDR(pnl)}
                          </p>
                        ) : (
                          <p className="text-xs text-muted-foreground">{formatIDR(totalCost)}</p>
                        )}
                      </div>
                      <div className="flex gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => openEdit(s)}
                          className="min-w-9 min-h-9"
                          aria-label="Edit stock"
                        >
                          <Edit2 className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          onClick={async () => {
                            if (
                              await confirmDialog(
                                s.linkedTransactionId
                                  ? {
                                      title: `Delete ${s.symbol} and its linked transaction?`,
                                      description: "This also deletes the linked transaction.",
                                    }
                                  : { title: `Delete ${s.symbol} from portfolio?` },
                              )
                            ) {
                              deleteMutation.mutate(s.id)
                            }
                          }}
                          className="min-w-9 min-h-9"
                          aria-label="Delete stock"
                        >
                          <Trash2 className="h-3.5 w-3.5 text-red-500" />
                        </Button>
                      </div>
                    </div>
                  </div>
                  <div className="mt-1 flex items-center gap-3 text-[10px] text-muted-foreground">
                    {currentPricePerLot != null && (
                      <span>{formatIDR(currentPricePerLot)} / lot</span>
                    )}
                    {pnlPercent != null && (
                      <span className={pnlPercent >= 0 ? "text-emerald-500" : "text-red-500"}>
                        {pnlPercent >= 0 ? "+" : ""}
                        {pnlPercent.toFixed(1)}%
                      </span>
                    )}
                    {pnl != null && <span>Cost: {formatIDR(totalCost)}</span>}
                  </div>
                </div>
              )
            })
          )}
        </CardContent>
      </Card>

      {/* Sales */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-medium">Stock Sales</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {sales.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-4">
              No stock sales recorded yet.
            </p>
          ) : (
            sales.map((s) => (
              <div
                key={s.id}
                className="flex items-center justify-between gap-3 rounded-lg border p-3 group"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">
                    {s.symbol} — {s.lots} {s.lots === 1 ? "lot" : "lots"}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {formatDate(s.date)} • {s.walletName ?? "Wallet"}
                    {s.notes && ` • ${s.notes}`}
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <span className="text-sm font-semibold text-emerald-600 dark:text-emerald-400 mr-1">
                    +{formatIDR(s.proceeds)}
                  </span>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => openEditSale(s)}
                    aria-label="Edit sale"
                    className="lg:opacity-0 lg:group-hover:opacity-100 transition-opacity"
                  >
                    <Edit2 className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={async () => {
                      if (
                        await confirmDialog(
                          s.linkedTransactionId
                            ? {
                                title: "Delete this stock sale and linked transaction?",
                                description: "This also deletes the linked transaction.",
                              }
                            : { title: "Delete this stock sale?" },
                        )
                      ) {
                        deleteSaleMutation.mutate(s.id)
                      }
                    }}
                    aria-label="Delete sale"
                    className="lg:opacity-0 lg:group-hover:opacity-100 transition-opacity"
                  >
                    <Trash2 className="h-3.5 w-3.5 text-red-500" />
                  </Button>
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
