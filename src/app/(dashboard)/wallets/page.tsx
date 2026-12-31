"use client"

import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  Plus,
  Wallet as WalletIcon,
  ArrowLeftRight,
  Pencil,
  Trash2,
  Loader2,
  Archive,
  ArchiveRestore,
  Banknote,
  Landmark,
  Smartphone,
  Scale,
} from "lucide-react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { confirmDialog } from "@/components/ui/confirm-dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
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
import { WalletReconcileDialog } from "@/components/wallets/wallet-reconcile-dialog"
import { formatIDR, formatDate } from "@/lib/utils"
import { apiGet } from "@/lib/api-get"
import { apiMutate, isQueuedResult } from "@/lib/api-mutate"
import { toast } from "sonner"

type WalletType = "CASH" | "BANK" | "EWALLET"

interface Wallet {
  id: string
  name: string
  type: WalletType
  openingBalance: number
  archived: boolean
  balance: number
}

interface WalletsResponse {
  wallets: Wallet[]
  totalWalletBalance: number
  cashOnHand: number
}

interface Transfer {
  id: string
  fromWalletId: string
  fromWalletName: string
  toWalletId: string
  toWalletName: string
  amount: number
  fee: number
  date: string
  notes: string | null
}

const WALLET_TYPES: { value: WalletType; label: string }[] = [
  { value: "CASH", label: "Cash" },
  { value: "BANK", label: "Bank" },
  { value: "EWALLET", label: "E-Wallet" },
]

const TYPE_ICONS = {
  CASH: Banknote,
  BANK: Landmark,
  EWALLET: Smartphone,
} as const

export default function WalletsPage() {
  const queryClient = useQueryClient()
  const [walletDialogOpen, setWalletDialogOpen] = useState(false)
  const [editingWallet, setEditingWallet] = useState<Wallet | null>(null)
  const [walletForm, setWalletForm] = useState<{
    name: string
    type: WalletType
    openingBalance: string
    archived: boolean
  }>({ name: "", type: "BANK", openingBalance: "0", archived: false })
  const [walletError, setWalletError] = useState("")
  const [reconcileWallet, setReconcileWallet] = useState<Wallet | null>(null)

  const [transferDialogOpen, setTransferDialogOpen] = useState(false)
  const [editingTransfer, setEditingTransfer] = useState<Transfer | null>(null)
  const [transferForm, setTransferForm] = useState({
    fromWalletId: "",
    toWalletId: "",
    amount: "",
    fee: "",
    date: new Date().toISOString().split("T")[0],
    notes: "",
  })
  const [transferError, setTransferError] = useState("")

  const { data, isLoading } = useQuery<WalletsResponse>({
    queryKey: ["wallets"],
    queryFn: () => apiGet<WalletsResponse>("/api/wallets"),
  })

  const { data: transfersData, isLoading: transfersLoading } = useQuery<{ data: Transfer[] }>({
    queryKey: ["transfers"],
    queryFn: () => apiGet<{ data: Transfer[] }>("/api/transfers"),
  })

  const wallets = data?.wallets ?? []
  const activeWallets = wallets.filter((w) => !w.archived)
  const transfers = transfersData?.data ?? []

  function invalidate() {
    queryClient.invalidateQueries({ queryKey: ["wallets"] })
    queryClient.invalidateQueries({ queryKey: ["transfers"] })
    queryClient.invalidateQueries({ queryKey: ["transactions"] })
    queryClient.invalidateQueries({ queryKey: ["dashboard"] })
    queryClient.invalidateQueries({ queryKey: ["net-worth"] })
    queryClient.invalidateQueries({ queryKey: ["gold"] })
    queryClient.invalidateQueries({ queryKey: ["stocks"] })
    queryClient.invalidateQueries({ queryKey: ["dividends"] })
  }

  function openCreateWallet() {
    setEditingWallet(null)
    setWalletForm({ name: "", type: "BANK", openingBalance: "0", archived: false })
    setWalletError("")
    setWalletDialogOpen(true)
  }

  function openEditWallet(wallet: Wallet) {
    setEditingWallet(wallet)
    setWalletForm({
      name: wallet.name,
      type: wallet.type,
      openingBalance: String(wallet.openingBalance),
      archived: wallet.archived,
    })
    setWalletError("")
    setWalletDialogOpen(true)
  }

  const saveWalletMutation = useMutation({
    mutationFn: async () => {
      const openingBalance = Number(walletForm.openingBalance || "0")
      if (!walletForm.name.trim()) throw new Error("Wallet name is required")
      if (!Number.isFinite(openingBalance)) throw new Error("Opening balance must be a number")
      const payload = {
        name: walletForm.name.trim(),
        type: walletForm.type,
        openingBalance,
        ...(editingWallet ? { archived: walletForm.archived } : {}),
      }
      return apiMutate(editingWallet ? `/api/wallets/${editingWallet.id}` : "/api/wallets", {
        method: editingWallet ? "PATCH" : "POST",
        body: payload,
      })
    },
    onSuccess: (result) => {
      invalidate()
      toast[isQueuedResult(result) ? "info" : "success"](
        isQueuedResult(result)
          ? "Saved offline — will sync when you reconnect"
          : editingWallet
            ? "Wallet updated"
            : "Wallet created",
      )
      setWalletDialogOpen(false)
    },
    onError: (err) => setWalletError(err instanceof Error ? err.message : "Failed to save wallet"),
  })

  const archiveMutation = useMutation({
    mutationFn: ({ id, archived }: { id: string; archived: boolean }) =>
      apiMutate(`/api/wallets/${id}`, { method: "PATCH", body: { archived } }),
    onSuccess: (result) => {
      invalidate()
      toast[isQueuedResult(result) ? "info" : "success"](
        isQueuedResult(result) ? "Saved offline — will sync when you reconnect" : "Wallet updated",
      )
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to update wallet"),
  })

  function openCreateTransfer() {
    setEditingTransfer(null)
    setTransferForm({
      fromWalletId: activeWallets[0]?.id ?? "",
      toWalletId: activeWallets[1]?.id ?? "",
      amount: "",
      fee: "",
      date: new Date().toISOString().split("T")[0],
      notes: "",
    })
    setTransferError("")
    setTransferDialogOpen(true)
  }

  function openEditTransfer(transfer: Transfer) {
    setEditingTransfer(transfer)
    setTransferForm({
      fromWalletId: transfer.fromWalletId,
      toWalletId: transfer.toWalletId,
      amount: String(transfer.amount),
      fee: transfer.fee ? String(transfer.fee) : "",
      date: new Date(transfer.date).toISOString().split("T")[0],
      notes: transfer.notes ?? "",
    })
    setTransferError("")
    setTransferDialogOpen(true)
  }

  const saveTransferMutation = useMutation({
    mutationFn: async () => {
      const amount = Number(transferForm.amount)
      const fee = Number(transferForm.fee || "0")
      if (!transferForm.fromWalletId || !transferForm.toWalletId)
        throw new Error("Choose source and destination wallets")
      if (transferForm.fromWalletId === transferForm.toWalletId)
        throw new Error("Source and destination wallets must be different")
      if (!Number.isFinite(amount) || amount <= 0) throw new Error("Enter a positive amount")
      if (!Number.isFinite(fee) || fee < 0) throw new Error("Fee must be 0 or greater")
      const payload = {
        fromWalletId: transferForm.fromWalletId,
        toWalletId: transferForm.toWalletId,
        amount,
        fee,
        date: new Date(transferForm.date).toISOString(),
        notes: transferForm.notes || undefined,
      }
      return apiMutate(
        editingTransfer ? `/api/transfers/${editingTransfer.id}` : "/api/transfers",
        {
          method: editingTransfer ? "PATCH" : "POST",
          body: payload,
        },
      )
    },
    onSuccess: (result) => {
      invalidate()
      toast[isQueuedResult(result) ? "info" : "success"](
        isQueuedResult(result)
          ? "Saved offline — will sync when you reconnect"
          : editingTransfer
            ? "Transfer updated"
            : "Transfer recorded",
      )
      setTransferDialogOpen(false)
    },
    onError: (err) =>
      setTransferError(err instanceof Error ? err.message : "Failed to save transfer"),
  })

  const deleteTransferMutation = useMutation({
    mutationFn: (id: string) => apiMutate(`/api/transfers/${id}`, { method: "DELETE" }),
    onSuccess: (result) => {
      invalidate()
      toast[isQueuedResult(result) ? "info" : "success"](
        isQueuedResult(result)
          ? "Deleted offline — will sync when you reconnect"
          : "Transfer deleted",
      )
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to delete transfer"),
  })

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Wallets</h1>
          <p className="text-sm text-muted-foreground">
            Track balances per account and move money between them
          </p>
        </div>
        <div className="flex gap-2 w-full sm:w-auto">
          <Dialog open={walletDialogOpen} onOpenChange={setWalletDialogOpen}>
            <DialogTrigger asChild>
              <Button size="sm" onClick={openCreateWallet} className="w-full sm:w-auto">
                <Plus className="h-4 w-4 mr-1" />
                Add Wallet
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>{editingWallet ? "Edit Wallet" : "Add Wallet"}</DialogTitle>
              </DialogHeader>
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  setWalletError("")
                  saveWalletMutation.mutate()
                }}
                className="space-y-4"
              >
                <div className="space-y-2">
                  <Label htmlFor="walletName">Name</Label>
                  <Input
                    id="walletName"
                    placeholder="e.g., BCA, Cash, GoPay"
                    value={walletForm.name}
                    onChange={(e) => setWalletForm((f) => ({ ...f, name: e.target.value }))}
                  />
                </div>
                <div className="space-y-2">
                  <Label>Type</Label>
                  <Select
                    value={walletForm.type}
                    onValueChange={(v) => setWalletForm((f) => ({ ...f, type: v as WalletType }))}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {WALLET_TYPES.map((t) => (
                        <SelectItem key={t.value} value={t.value}>
                          {t.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="openingBalance">Opening balance (Rp)</Label>
                  <Input
                    id="openingBalance"
                    type="number"
                    min="0"
                    value={walletForm.openingBalance}
                    onChange={(e) =>
                      setWalletForm((f) => ({ ...f, openingBalance: e.target.value }))
                    }
                  />
                  <p className="text-xs text-muted-foreground">
                    Money that already existed in this wallet before you started tracking.
                  </p>
                </div>
                {editingWallet && (
                  <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
                    <div className="space-y-0.5">
                      <Label htmlFor="walletArchived" className="text-sm font-medium">
                        Archived
                      </Label>
                      <p className="text-xs text-muted-foreground">
                        Archived wallets cannot receive new records.
                      </p>
                    </div>
                    <input
                      id="walletArchived"
                      type="checkbox"
                      checked={walletForm.archived}
                      onChange={(e) => setWalletForm((f) => ({ ...f, archived: e.target.checked }))}
                    />
                  </div>
                )}
                {walletError && (
                  <div className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
                    {walletError}
                  </div>
                )}
                <Button type="submit" className="w-full" disabled={saveWalletMutation.isPending}>
                  {saveWalletMutation.isPending && (
                    <Loader2 className="h-4 w-4 animate-spin mr-1" />
                  )}
                  {editingWallet ? "Save Changes" : "Create Wallet"}
                </Button>
              </form>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Total Wallet Balance</CardTitle>
            <WalletIcon className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{formatIDR(data?.totalWalletBalance ?? 0)}</div>
            <p className="text-xs text-muted-foreground mt-1">All wallets combined</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Cash on Hand</CardTitle>
            <Banknote className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{formatIDR(data?.cashOnHand ?? 0)}</div>
            <p className="text-xs text-muted-foreground mt-1">Cash-type wallets only</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-medium">Your Wallets</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {isLoading ? (
            Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-16 w-full" />)
          ) : wallets.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-6">
              No wallets yet. Add your first wallet.
            </p>
          ) : (
            wallets.map((wallet) => {
              const Icon = TYPE_ICONS[wallet.type]
              return (
                <div
                  key={wallet.id}
                  className="flex items-center justify-between gap-3 rounded-lg border p-3 group"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-medium truncate">{wallet.name}</p>
                        <Badge variant="secondary" className="text-[10px]">
                          {WALLET_TYPES.find((t) => t.value === wallet.type)?.label}
                        </Badge>
                        {wallet.archived && (
                          <Badge variant="outline" className="text-[10px]">
                            Archived
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Opening: {formatIDR(wallet.openingBalance)}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <span className="text-sm font-semibold tabular-nums">
                      {formatIDR(wallet.balance)}
                    </span>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => setReconcileWallet(wallet)}
                      aria-label={wallet.archived ? "View adjustments" : "Reconcile wallet"}
                      title={wallet.archived ? "View adjustments" : "Reconcile wallet"}
                      className="lg:opacity-0 lg:group-hover:opacity-100 transition-opacity"
                    >
                      <Scale className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => openEditWallet(wallet)}
                      aria-label="Edit wallet"
                      className="lg:opacity-0 lg:group-hover:opacity-100 transition-opacity"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      onClick={async () => {
                        if (wallet.archived) {
                          archiveMutation.mutate({ id: wallet.id, archived: false })
                          return
                        }
                        if (
                          await confirmDialog({
                            title: `Archive ${wallet.name}?`,
                            description: "A wallet can only be archived when its balance is zero.",
                          })
                        ) {
                          archiveMutation.mutate({ id: wallet.id, archived: true })
                        }
                      }}
                      aria-label={wallet.archived ? "Unarchive wallet" : "Archive wallet"}
                      className="lg:opacity-0 lg:group-hover:opacity-100 transition-opacity"
                    >
                      {wallet.archived ? (
                        <ArchiveRestore className="h-3.5 w-3.5" />
                      ) : (
                        <Archive className="h-3.5 w-3.5" />
                      )}
                    </Button>
                  </div>
                </div>
              )
            })
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="text-sm font-medium flex items-center gap-2">
            <ArrowLeftRight className="h-4 w-4" />
            Transfers
          </CardTitle>
          <Dialog open={transferDialogOpen} onOpenChange={setTransferDialogOpen}>
            <DialogTrigger asChild>
              <Button
                size="sm"
                variant="outline"
                onClick={openCreateTransfer}
                disabled={activeWallets.length < 2}
              >
                <Plus className="h-4 w-4 mr-1" />
                New Transfer
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>{editingTransfer ? "Edit Transfer" : "New Transfer"}</DialogTitle>
              </DialogHeader>
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  setTransferError("")
                  saveTransferMutation.mutate()
                }}
                className="space-y-4"
              >
                <div className="space-y-2">
                  <Label>From</Label>
                  <Select
                    value={transferForm.fromWalletId}
                    onValueChange={(v) => setTransferForm((f) => ({ ...f, fromWalletId: v }))}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Select source wallet" />
                    </SelectTrigger>
                    <SelectContent>
                      {activeWallets.map((w) => (
                        <SelectItem key={w.id} value={w.id}>
                          {w.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>To</Label>
                  <Select
                    value={transferForm.toWalletId}
                    onValueChange={(v) => setTransferForm((f) => ({ ...f, toWalletId: v }))}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Select destination wallet" />
                    </SelectTrigger>
                    <SelectContent>
                      {activeWallets.map((w) => (
                        <SelectItem key={w.id} value={w.id}>
                          {w.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <Label htmlFor="transferAmount">Amount (Rp)</Label>
                    <Input
                      id="transferAmount"
                      type="number"
                      min="1"
                      value={transferForm.amount}
                      onChange={(e) => setTransferForm((f) => ({ ...f, amount: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="transferFee">Fee (Rp)</Label>
                    <Input
                      id="transferFee"
                      type="number"
                      min="0"
                      value={transferForm.fee}
                      onChange={(e) => setTransferForm((f) => ({ ...f, fee: e.target.value }))}
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="transferDate">Date</Label>
                  <Input
                    id="transferDate"
                    type="date"
                    value={transferForm.date}
                    onChange={(e) => setTransferForm((f) => ({ ...f, date: e.target.value }))}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="transferNotes">Notes (optional)</Label>
                  <Input
                    id="transferNotes"
                    value={transferForm.notes}
                    onChange={(e) => setTransferForm((f) => ({ ...f, notes: e.target.value }))}
                  />
                </div>
                {transferError && (
                  <div className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
                    {transferError}
                  </div>
                )}
                <Button type="submit" className="w-full" disabled={saveTransferMutation.isPending}>
                  {saveTransferMutation.isPending && (
                    <Loader2 className="h-4 w-4 animate-spin mr-1" />
                  )}
                  {editingTransfer ? "Save Changes" : "Record Transfer"}
                </Button>
              </form>
            </DialogContent>
          </Dialog>
        </CardHeader>
        <CardContent className="space-y-2">
          {transfersLoading ? (
            Array.from({ length: 2 }).map((_, i) => <Skeleton key={i} className="h-14 w-full" />)
          ) : transfers.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-6">No transfers yet.</p>
          ) : (
            transfers.map((t) => (
              <div
                key={t.id}
                className="flex items-center justify-between gap-3 rounded-lg border p-3 group"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">
                    {t.fromWalletName} → {t.toWalletName}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {formatDate(t.date)}
                    {t.fee > 0 && ` • Fee ${formatIDR(t.fee)}`}
                    {t.notes && ` • ${t.notes}`}
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <span className="text-sm font-semibold tabular-nums">{formatIDR(t.amount)}</span>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => openEditTransfer(t)}
                    aria-label="Edit transfer"
                    className="lg:opacity-0 lg:group-hover:opacity-100 transition-opacity"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={async () => {
                      if (await confirmDialog({ title: "Delete this transfer?" })) {
                        deleteTransferMutation.mutate(t.id)
                      }
                    }}
                    aria-label="Delete transfer"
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

      {reconcileWallet && (
        <WalletReconcileDialog
          wallet={reconcileWallet}
          onClose={() => setReconcileWallet(null)}
          onChanged={invalidate}
        />
      )}
    </div>
  )
}
