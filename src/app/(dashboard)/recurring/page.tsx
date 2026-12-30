"use client"

import { useState } from "react"
import { apiGet } from "@/lib/api-get"
import { useForm, Controller } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "zod"
import { recurringFormSchema } from "@/lib/validation"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import {
  Plus,
  Pencil,
  Trash2,
  Loader2,
  Repeat,
  Calendar,
  Clock,
  TrendingUp,
  TrendingDown,
  ToggleLeft,
  ToggleRight,
  Target,
  SkipForward,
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
import { formatDate } from "@/lib/utils"
import { formatIDR } from "@/lib/utils"
import { FormError, fieldErrorProps } from "@/components/ui/form-error"
import { toast } from "sonner"
import { apiMutate, isQueuedResult } from "@/lib/api-mutate"

interface RecurringTransaction {
  id: string
  type: string
  category: string
  amount: number
  description: string
  frequency: string
  startDate: string
  endDate: string | null
  nextDate: string
  active: boolean
  savingsGoalId: string | null
  savingsGoalName: string | null
  walletId: string
  walletName: string | null
}

type RecurringFormData = z.infer<typeof recurringFormSchema>

type RecurringPayload = {
  type: "INCOME" | "EXPENSE"
  category: string
  amount: number
  description: string
  frequency: "WEEKLY" | "MONTHLY" | "YEARLY"
  startDate: string
  endDate: string | null
  nextDate: string
  savingsGoalId: string | null
  walletId: string
}

const PREDEFINED_INCOME = [
  "SALARY",
  "FREELANCE",
  "BUSINESS",
  "INVESTMENT",
  "DIVIDEND",
  "INTEREST",
  "RENTAL",
  "GIFT",
  "REFUND",
  "OTHER_INCOME",
] as const

const PREDEFINED_EXPENSE = [
  "FOOD",
  "TRANSPORTATION",
  "HOUSING",
  "UTILITIES",
  "HEALTHCARE",
  "EDUCATION",
  "ENTERTAINMENT",
  "SHOPPING",
  "TRAVEL",
  "INSURANCE",
  "TAX",
  "SUBSCRIPTION",
  "OTHER_EXPENSE",
] as const

const FREQUENCIES = [
  { value: "WEEKLY", label: "Weekly" },
  { value: "MONTHLY", label: "Monthly" },
  { value: "YEARLY", label: "Yearly" },
]

function frequencyLabel(freq: string): string {
  switch (freq) {
    case "WEEKLY":
      return "Weekly"
    case "MONTHLY":
      return "Monthly"
    case "YEARLY":
      return "Yearly"
    default:
      return freq
  }
}

function getNextOccurrenceText(nextDate: string): string {
  const next = new Date(nextDate)
  const now = new Date()
  const diffDays = Math.ceil((next.getTime() - now.getTime()) / (1000 * 60 * 60 * 24))

  if (diffDays < 0) return "Overdue"
  if (diffDays === 0) return "Today"
  if (diffDays === 1) return "Tomorrow"
  if (diffDays <= 7) return `In ${diffDays} days`
  if (diffDays <= 30) return `In ${Math.floor(diffDays / 7)} weeks`
  return formatDate(next)
}

export default function RecurringPage() {
  const queryClient = useQueryClient()
  const [isDialogOpen, setIsDialogOpen] = useState(false)
  const [editing, setEditing] = useState<RecurringTransaction | null>(null)

  const {
    register,
    handleSubmit: formSubmit,
    control,
    reset,
    watch,
    formState: { errors },
  } = useForm<RecurringFormData>({
    resolver: zodResolver(recurringFormSchema),
    defaultValues: {
      type: "EXPENSE",
      category: "",
      amount: "",
      description: "",
      frequency: "MONTHLY",
      startDate: new Date().toISOString().split("T")[0],
      endDate: "",
      nextDate: new Date().toISOString().split("T")[0],
      savingsGoalId: "",
      walletId: "",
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

  const formType = watch("type")

  const { data: recurring, isLoading } = useQuery<RecurringTransaction[]>({
    queryKey: ["recurring-transactions"],
    queryFn: async () => {
      return apiGet<RecurringTransaction[]>("/api/recurring-transactions")
    },
  })

  const { data: goals } = useQuery<
    Array<{ id: string; name: string; targetAmount: number; savedAmount: number }>
  >({
    queryKey: ["goals"],
    queryFn: async () => {
      return apiGet<Array<{ id: string; name: string; targetAmount: number; savedAmount: number }>>(
        "/api/goals",
      )
    },
  })

  const { data: customCategories } = useQuery<Array<{ id: string; name: string; type: string }>>({
    queryKey: ["categories"],
    queryFn: async () => {
      return apiGet<Array<{ id: string; name: string; type: string }>>("/api/categories")
    },
  })

  const createMutation = useMutation({
    mutationFn: async (data: RecurringPayload) =>
      apiMutate("/api/recurring-transactions", { method: "POST", body: data }),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["recurring-transactions"] })
      toast[isQueuedResult(result) ? "info" : "success"](
        isQueuedResult(result)
          ? "Saved offline — will sync when you reconnect"
          : "Recurring transaction created",
      )
      resetForm()
    },
    onError: (err) => toast.error(err.message || "Failed to create recurring transaction"),
  })

  const updateMutation = useMutation({
    mutationFn: async (data: RecurringPayload & { id: string }) =>
      apiMutate(`/api/recurring-transactions/${data.id}`, {
        method: "PATCH",
        body: data,
      }),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["recurring-transactions"] })
      toast[isQueuedResult(result) ? "info" : "success"](
        isQueuedResult(result)
          ? "Saved offline — will sync when you reconnect"
          : "Recurring transaction updated",
      )
      resetForm()
    },
    onError: (err) => toast.error(err.message || "Failed to update recurring transaction"),
  })

  const deleteMutation = useMutation({
    mutationFn: async (id: string) =>
      apiMutate(`/api/recurring-transactions/${id}`, { method: "DELETE" }),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["recurring-transactions"] })
      toast[isQueuedResult(result) ? "info" : "success"](
        isQueuedResult(result)
          ? "Deleted offline — will sync when you reconnect"
          : "Recurring transaction deleted",
      )
    },
    onError: (err) => toast.error(err.message || "Failed to delete recurring transaction"),
  })

  const skipMutation = useMutation({
    mutationFn: async (id: string) =>
      apiMutate<{ nextDate: string; finished: boolean }>(`/api/recurring-transactions/${id}/skip`, {
        method: "POST",
      }),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["recurring-transactions"] })
      if (isQueuedResult(result)) {
        toast.info("Skipped offline — will sync when you reconnect")
        return
      }
      toast.success(
        result.finished
          ? "Skipped — schedule completed (past its end date)"
          : `Skipped — next: ${formatDate(result.nextDate)}`,
      )
    },
    onError: (err) => toast.error(err.message || "Failed to skip occurrence"),
  })

  const toggleMutation = useMutation({
    mutationFn: async (data: { id: string; active: boolean }) =>
      apiMutate(`/api/recurring-transactions/${data.id}`, {
        method: "PATCH",
        body: { active: data.active },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["recurring-transactions"] })
    },
    onError: (err) => toast.error(err.message || "Failed to toggle recurring transaction"),
  })

  function resetForm() {
    setEditing(null)
    reset({
      type: "EXPENSE",
      category: "",
      amount: "",
      description: "",
      frequency: "MONTHLY",
      startDate: new Date().toISOString().split("T")[0],
      endDate: "",
      nextDate: new Date().toISOString().split("T")[0],
      savingsGoalId: "",
      walletId: "",
    })
    setIsDialogOpen(false)
  }

  function openEdit(item: RecurringTransaction) {
    setEditing(item)
    reset({
      type: item.type as "INCOME" | "EXPENSE",
      category: item.category,
      amount: item.amount.toString(),
      description: item.description,
      frequency: item.frequency as "WEEKLY" | "MONTHLY" | "YEARLY",
      startDate: new Date(item.startDate).toISOString().split("T")[0],
      endDate: item.endDate ? new Date(item.endDate).toISOString().split("T")[0] : "",
      nextDate: new Date(item.nextDate).toISOString().split("T")[0],
      savingsGoalId: item.savingsGoalId ?? "",
      walletId: item.walletId,
    })
    setIsDialogOpen(true)
  }

  function onFormSubmit(data: RecurringFormData) {
    const payload = {
      type: data.type,
      category: data.category,
      amount: parseFloat(data.amount),
      description: data.description,
      frequency: data.frequency,
      startDate: new Date(data.startDate).toISOString(),
      endDate: data.endDate ? new Date(data.endDate).toISOString() : null,
      nextDate: new Date(data.nextDate).toISOString(),
      savingsGoalId: data.savingsGoalId || null,
      walletId: data.walletId,
    }

    if (editing) {
      updateMutation.mutate({ id: editing.id, ...payload })
    } else {
      createMutation.mutate(payload)
    }
  }

  const userCats = (customCategories ?? []).filter((c) => c.type === formType).map((c) => c.name)
  const predefined = formType === "INCOME" ? PREDEFINED_INCOME : PREDEFINED_EXPENSE
  const categories = [
    ...predefined,
    ...userCats.filter((c) => !(predefined as readonly string[]).includes(c)),
  ]

  // Sort: active first, then by nextDate
  const sorted = (recurring ?? []).sort((a, b) => {
    if (a.active !== b.active) return a.active ? -1 : 1
    return new Date(a.nextDate).getTime() - new Date(b.nextDate).getTime()
  })

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Recurring Transactions</h1>
          <p className="text-sm text-muted-foreground">
            Set up automatic transactions that repeat on a schedule
          </p>
        </div>
        <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
          <DialogTrigger asChild>
            <Button size="sm" onClick={() => resetForm()} className="w-full sm:w-auto">
              <Plus className="h-4 w-4 mr-1" />
              Add Recurring
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                {editing ? "Edit Recurring Transaction" : "New Recurring Transaction"}
              </DialogTitle>
            </DialogHeader>
            <form onSubmit={formSubmit(onFormSubmit)} className="space-y-4">
              <div className="space-y-2">
                <Label>Type</Label>
                <Controller
                  name="type"
                  control={control}
                  render={({ field }) => (
                    <div className="flex gap-2">
                      {["INCOME", "EXPENSE"].map((t) => (
                        <Button
                          key={t}
                          type="button"
                          variant={field.value === t ? "default" : "outline"}
                          size="sm"
                          onClick={() => {
                            field.onChange(t)
                          }}
                          className="flex-1"
                        >
                          {t === "INCOME" ? (
                            <TrendingUp className="h-4 w-4 mr-1" />
                          ) : (
                            <TrendingDown className="h-4 w-4 mr-1" />
                          )}
                          {t.charAt(0) + t.slice(1).toLowerCase()}
                        </Button>
                      ))}
                    </div>
                  )}
                />
                <FormError errors={errors} name="type" />
              </div>

              <div className="space-y-2">
                <Label htmlFor="cat">Category</Label>
                <Controller
                  name="category"
                  control={control}
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange} required>
                      <SelectTrigger {...fieldErrorProps(errors, "category")}>
                        <SelectValue placeholder="Select category" />
                      </SelectTrigger>
                      <SelectContent>
                        {categories.map((cat) => (
                          <SelectItem key={cat} value={cat}>
                            {cat.replace("_", " ")}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
                <FormError errors={errors} name="category" />
              </div>

              <div className="space-y-2">
                <Label htmlFor="amount">Amount (Rp)</Label>
                <Input
                  id="amount"
                  type="text"
                  inputMode="numeric"
                  placeholder="100000"
                  delimiters="period"
                  {...fieldErrorProps(errors, "amount")}
                  {...register("amount", { required: true })}
                />
                <FormError errors={errors} name="amount" />
              </div>

              <div className="space-y-2">
                <Label htmlFor="desc">Description</Label>
                <Input
                  id="desc"
                  placeholder="e.g., Monthly salary"
                  {...fieldErrorProps(errors, "description")}
                  {...register("description", { required: true })}
                />
                <FormError errors={errors} name="description" />
              </div>

              <div className="space-y-2">
                <Label>Frequency</Label>
                <Controller
                  name="frequency"
                  control={control}
                  render={({ field }) => (
                    <div className="flex gap-2">
                      {FREQUENCIES.map((f) => (
                        <Button
                          key={f.value}
                          type="button"
                          variant={field.value === f.value ? "default" : "outline"}
                          size="sm"
                          onClick={() => field.onChange(f.value)}
                          className="flex-1"
                        >
                          <Clock className="h-4 w-4 mr-1" />
                          {f.label}
                        </Button>
                      ))}
                    </div>
                  )}
                />
                <FormError errors={errors} name="frequency" />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label htmlFor="startDate">Start Date</Label>
                  <Input
                    id="startDate"
                    type="date"
                    {...fieldErrorProps(errors, "startDate")}
                    {...register("startDate", { required: true })}
                  />
                  <FormError errors={errors} name="startDate" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="nextDate">Next Occurrence</Label>
                  <Input
                    id="nextDate"
                    type="date"
                    {...fieldErrorProps(errors, "nextDate")}
                    {...register("nextDate", { required: true })}
                  />
                  <FormError errors={errors} name="nextDate" />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="endDate">
                  End Date <span className="text-xs text-muted-foreground">(optional)</span>
                </Label>
                <Input id="endDate" type="date" {...register("endDate")} />
                <p className="text-xs text-muted-foreground">
                  Leave empty for no end date (repeats indefinitely)
                </p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="walletId">Wallet</Label>
                <Controller
                  name="walletId"
                  control={control}
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger id="walletId">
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
                <FormError errors={errors} name="walletId" />
              </div>

              <div className="space-y-2">
                <Label htmlFor="savingsGoalId">
                  Savings goal <span className="text-xs text-muted-foreground">(optional)</span>
                </Label>
                <Controller
                  name="savingsGoalId"
                  control={control}
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger id="savingsGoalId">
                        <SelectValue placeholder="No goal — just a transaction" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="">No goal</SelectItem>
                        {(goals ?? []).map((g) => (
                          <SelectItem key={g.id} value={g.id}>
                            {g.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
                <p className="text-xs text-muted-foreground">
                  Each time this fires, the amount is also added to the selected goal&apos;s
                  progress.
                </p>
              </div>

              <Button
                type="submit"
                className="w-full"
                disabled={createMutation.isPending || updateMutation.isPending}
              >
                {(createMutation.isPending || updateMutation.isPending) && (
                  <Loader2 className="h-4 w-4 animate-spin mr-1" />
                )}
                {editing ? "Update" : "Create"} Recurring Transaction
              </Button>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      {/* Summary */}
      {recurring && recurring.length > 0 && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium">Active Schedules</CardTitle>
              <Repeat className="h-4 w-4 text-emerald-500" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{recurring.filter((r) => r.active).length}</div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium">Monthly Total</CardTitle>
              <TrendingUp className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400">
                {formatIDR(
                  recurring
                    .filter((r) => r.active && r.type === "INCOME")
                    .reduce((s, r) => s + r.amount, 0),
                )}
              </div>
              <p className="text-xs text-muted-foreground mt-1">Monthly income recurring</p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium">Monthly Expenses</CardTitle>
              <TrendingDown className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-red-600 dark:text-red-400">
                {formatIDR(
                  recurring
                    .filter((r) => r.active && r.type === "EXPENSE")
                    .reduce((s, r) => s + r.amount, 0),
                )}
              </div>
              <p className="text-xs text-muted-foreground mt-1">Monthly expense recurring</p>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Recurring Transactions List */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Repeat className="h-5 w-5" />
            Recurring Schedules
            {recurring && (
              <span className="text-sm font-normal text-muted-foreground">
                ({recurring.length} total)
              </span>
            )}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {isLoading ? (
            Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-20 w-full" />)
          ) : sorted.length === 0 ? (
            <div className="text-center py-8">
              <Repeat className="h-12 w-12 mx-auto text-muted-foreground/40 mb-3" />
              <p className="text-sm text-muted-foreground mb-1">No recurring transactions yet.</p>
              <p className="text-xs text-muted-foreground">
                Set up recurring income (salary, freelance) or expenses (rent, subscriptions) that
                happen on a schedule.
              </p>
            </div>
          ) : (
            sorted.map((r) => {
              const nextText = getNextOccurrenceText(r.nextDate)
              return (
                <div
                  key={r.id}
                  className={`rounded-lg border p-3 sm:p-4 transition-colors group ${
                    !r.active ? "opacity-50" : "hover:bg-muted/50"
                  }`}
                >
                  <div className="flex items-start sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div
                        className={`flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-full ${
                          r.type === "INCOME"
                            ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                            : "bg-red-500/10 text-red-600 dark:text-red-400"
                        }`}
                      >
                        {r.type === "INCOME" ? (
                          <TrendingUp className="h-4 w-4 sm:h-5 sm:w-5" />
                        ) : (
                          <TrendingDown className="h-4 w-4 sm:h-5 sm:w-5" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="text-sm font-medium truncate">{r.description}</p>
                          <Badge variant="secondary" className="text-[10px] leading-none shrink-0">
                            {frequencyLabel(r.frequency)}
                          </Badge>
                          {r.savingsGoalId && r.savingsGoalName && (
                            <Badge variant="profit" className="text-[10px] leading-none shrink-0">
                              <Target className="h-2.5 w-2.5 mr-0.5" />
                              {r.savingsGoalName}
                            </Badge>
                          )}
                          {!r.active && (
                            <Badge
                              variant="secondary"
                              className="text-[10px] leading-none shrink-0"
                            >
                              Paused
                            </Badge>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground mt-0.5">
                          <span className="truncate">{r.category.replace("_", " ")}</span>
                          <span className="hidden sm:inline shrink-0" aria-hidden="true">
                            &bull;
                          </span>
                          <span
                            className={`truncate ${
                              nextText === "Overdue" ? "text-red-500 font-medium" : ""
                            }`}
                          >
                            <Calendar className="h-3 w-3 inline mr-0.5 shrink-0" />
                            Next: {nextText}
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <div className="text-right">
                        <p
                          className={`text-sm font-semibold ${
                            r.type === "INCOME"
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-red-600 dark:text-red-400"
                          }`}
                        >
                          {r.type === "INCOME" ? "+" : "-"}
                          {formatIDR(r.amount)}
                        </p>
                      </div>
                      <div className="flex gap-0.5 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity">
                        {r.active && (
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            onClick={() => skipMutation.mutate(r.id)}
                            disabled={skipMutation.isPending}
                            title="Skip next occurrence"
                            className="min-w-9 min-h-9"
                            aria-label="Skip next occurrence"
                          >
                            <SkipForward className="h-3.5 w-3.5" />
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => toggleMutation.mutate({ id: r.id, active: !r.active })}
                          title={r.active ? "Pause" : "Resume"}
                          className="min-w-9 min-h-9"
                          aria-label={
                            r.active
                              ? "Pause recurring transaction"
                              : "Resume recurring transaction"
                          }
                        >
                          {r.active ? (
                            <ToggleRight className="h-4 w-4 text-emerald-500" />
                          ) : (
                            <ToggleLeft className="h-4 w-4 text-muted-foreground" />
                          )}
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => openEdit(r)}
                          className="min-w-9 min-h-9"
                          aria-label="Edit recurring transaction"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          onClick={async () => {
                            if (
                              await confirmDialog({
                                title: `Delete "${r.description}" recurring transaction?`,
                              })
                            ) {
                              deleteMutation.mutate(r.id)
                            }
                          }}
                          className="min-w-9 min-h-9"
                          aria-label="Delete recurring transaction"
                        >
                          <Trash2 className="h-3.5 w-3.5 text-red-500" />
                        </Button>
                      </div>
                    </div>
                  </div>
                </div>
              )
            })
          )}
        </CardContent>
      </Card>
    </div>
  )
}
