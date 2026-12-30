import { z } from "zod"

// ─── Shared fields ───────────────────────────

/**
 * A date the server can actually parse.
 *
 * Accepts anything `new Date()` understands ("2026-09-21", full ISO
 * datetimes, …) but rejects unparseable strings. Without this, a bad date
 * reached handlers as `new Date("garbage")` → `Invalid Date`, which Prisma
 * rejects deep in the request, surfacing as a confusing 500 instead of a 400.
 */
export const dateString = z
  .string()
  .min(1, "Date is required")
  .refine((value) => !Number.isNaN(new Date(value).getTime()), "Invalid date")

// ─── Auth ────────────────────────────────────
export const registerSchema = z.object({
  name: z.string().min(1, "Name is required").max(100).optional(),
  // Trim + lowercase BEFORE the email check: the format validator rejects
  // strings with surrounding whitespace, so the transforms must run first.
  email: z.string().trim().toLowerCase().email("Invalid email address"),
  password: z.string().min(6, "Password must be at least 6 characters").max(128),
})

// ─── Wallets ─────────────────────────────────
export const createWalletSchema = z.object({
  name: z.string().trim().min(1, "Wallet name is required").max(100),
  type: z.enum(["CASH", "BANK", "EWALLET"], { message: "Type must be CASH, BANK, or EWALLET" }),
  openingBalance: z
    .number()
    .nonnegative("Opening balance must be 0 or greater")
    .finite()
    .optional(),
})

export const updateWalletSchema = z.object({
  name: z.string().trim().min(1, "Wallet name is required").max(100).optional(),
  type: z.enum(["CASH", "BANK", "EWALLET"], { message: "Type must be CASH, BANK, or EWALLET" }).optional(),
  openingBalance: z.number().finite().optional(),
  archived: z.boolean().optional(),
})

export const createTransferSchema = z.object({
  fromWalletId: z.string().min(1, "Source wallet is required"),
  toWalletId: z.string().min(1, "Destination wallet is required"),
  amount: z.number().positive("Amount must be positive").finite(),
  fee: z.number().nonnegative("Fee must be 0 or greater").finite().optional(),
  date: dateString.optional(),
  notes: z.string().max(500).optional(),
})

export const updateTransferSchema = createTransferSchema.partial()

// ─── Transactions ────────────────────────────
export const createTransactionSchema = z.object({
  type: z.enum(["INCOME", "EXPENSE"], { message: "Type must be INCOME or EXPENSE" }),
  category: z.string().min(1, "Category is required").max(100),
  amount: z.number().positive("Amount must be positive").finite(),
  description: z.string().min(1, "Description is required").max(500),
  date: dateString.optional(),
  walletId: z.string().min(1, "Wallet is required"),
})

export const updateTransactionSchema = createTransactionSchema.partial()

// ─── Categories ──────────────────────────────
export const createCategorySchema = z.object({
  name: z.string().min(1, "Name is required").max(50),
  type: z.enum(["INCOME", "EXPENSE"], { message: "Type must be INCOME or EXPENSE" }),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, "Color must be a hex color (e.g. #6366f1)")
    .optional(),
  ruleType: z.enum(["NEED", "WANT", "SAVINGS"]).nullable().optional(),
})

export const updateCategorySchema = createCategorySchema.partial()

// ─── Budgets ─────────────────────────────────
export const createBudgetSchema = z.object({
  categoryName: z.string().min(1, "Category is required").max(100),
  amount: z.number().nonnegative("Budget amount must be 0 or greater").finite(),
  month: z.string().regex(/^\d{4}-\d{2}$/, "Month must be in YYYY-MM format"),
  rolloverCap: z.number().nonnegative("Rollover cap must be >= 0").finite().nullable().optional(),
  canReduce: z.boolean().optional().default(true),
})

export const updateBudgetSchema = createBudgetSchema
  .partial()
  .omit({ categoryName: true, month: true })

// ─── Gold ────────────────────────────────────
export const createGoldSchema = z.object({
  type: z.enum(["BUY", "SELL"], { message: "Type must be BUY or SELL" }),
  weightGram: z.number().positive("Weight must be positive").finite(),
  pricePerGram: z.number().positive("Price must be positive").finite(),
  totalAmount: z.number().nonnegative().optional(),
  date: dateString.optional(),
  // Bought before tracking began: hold it as an asset, but don't reduce the
  // tracked cash balance.
  alreadyOwned: z.boolean().optional(),
  walletId: z.string().min(1).optional().nullable(),
  notes: z.string().max(500).optional(),
})

export const updateGoldSchema = createGoldSchema.partial()

// ─── Stocks ──────────────────────────────────
export const createStockSchema = z.object({
  symbol: z
    .string()
    .min(1, "Symbol is required")
    .max(10)
    .transform((s) => s.toUpperCase()),
  name: z.string().min(1, "Name is required").max(200),
  quantity: z.number().int("Quantity must be an integer").positive("Quantity must be positive"),
  buyPrice: z.number().positive("Buy price must be positive").finite(),
  date: dateString.optional(),
  // Bought before tracking began: hold it as an asset, but don't reduce the
  // tracked cash balance.
  alreadyOwned: z.boolean().optional(),
  walletId: z.string().min(1).optional().nullable(),
  notes: z.string().max(500).optional(),
})

export const updateStockSchema = createStockSchema.partial()

export const createStockSaleSchema = z.object({
  symbol: z
    .string()
    .min(1, "Symbol is required")
    .max(10)
    .transform((s) => s.toUpperCase().replace(/\.JK$/, "")),
  lots: z.number().int("Lots must be an integer").positive("Lots must be positive"),
  pricePerLot: z.number().positive("Price must be positive").finite(),
  walletId: z.string().min(1, "Wallet is required"),
  date: dateString.optional(),
  notes: z.string().max(500).optional(),
})

export const updateStockSaleSchema = createStockSaleSchema.partial()

// ─── Bank Savings ────────────────────────────
export const createBankSavingSchema = z.object({
  type: z.enum(["DEPOSIT", "WITHDRAWAL"], { message: "Type must be DEPOSIT or WITHDRAWAL" }),
  accountName: z.string().min(1, "Account name is required").max(100),
  amount: z.number().positive("Amount must be positive").finite(),
  date: dateString.optional(),
  // Balance that existed before tracking began: count it as savings, but don't
  // reduce the tracked cash balance.
  alreadyOwned: z.boolean().optional(),
  notes: z.string().max(500).optional(),
})

export const updateBankSavingSchema = createBankSavingSchema.partial()

// ─── Recurring Transactions ──────────────────
export const createRecurringSchema = z.object({
  type: z.enum(["INCOME", "EXPENSE"]),
  category: z.string().min(1, "Category is required").max(100),
  amount: z.number().positive("Amount must be positive").finite(),
  description: z.string().min(1, "Description is required").max(500),
  frequency: z.enum(["WEEKLY", "MONTHLY", "YEARLY"]),
  startDate: dateString,
  endDate: dateString.optional().nullable(),
  nextDate: dateString,
  active: z.boolean().optional(),
  walletId: z.string().min(1, "Wallet is required"),
  // Optional savings goal: each time the recurring fires, the amount is also
  // added to the goal's saved amount (e.g. a monthly "savings transfer").
  savingsGoalId: z.string().optional().nullable(),
})

export const updateRecurringSchema = createRecurringSchema.partial()

// ─── Savings Goals ───────────────────────────────
export const createGoalSchema = z.object({
  name: z.string().min(1, "Goal name is required").max(100),
  targetAmount: z.number().positive("Target amount must be positive").finite(),
  savedAmount: z.number().nonnegative("Saved amount must be >= 0").finite().optional(),
  targetDate: dateString.optional().nullable(),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, "Color must be a hex color (e.g. #6366f1)")
    .optional(),
})

export const updateGoalSchema = createGoalSchema.partial()

export const contributeGoalSchema = z.object({
  // Positive adds to the goal; negative withdraws from it. The handler clamps
  // the resulting balance at zero.
  amount: z.number().finite(),
})

// ─── AI Goal Plan (admin-only) ────────────────────
export const aiGoalPlanSchema = z.object({
  goalId: z.string().min(1, "Goal is required"),
  // The deadline to plan against. Optional only when the goal already has one.
  deadline: dateString.optional(),
  // User-selected options to include in the plan. All three default to true.
  includeSavings: z.boolean().optional().default(true),
  includeGold: z.boolean().optional().default(true),
  includeSellStocks: z.boolean().optional().default(true),
})

// ─── Loans / Debts ────────────────────────────────
export const createLoanSchema = z.object({
  name: z.string().min(1, "Loan name is required").max(100),
  principal: z.number().positive("Principal must be positive").finite(),
  remainingBalance: z.number().nonnegative("Remaining balance must be >= 0").finite(),
  interestRate: z.number().nonnegative("Interest rate must be >= 0").finite().optional().nullable(),
  monthlyPayment: z
    .number()
    .positive("Monthly payment must be positive")
    .finite()
    .optional()
    .nullable(),
  startDate: dateString,
  notes: z.string().max(500).optional(),
})

export const updateLoanSchema = createLoanSchema.partial()

export const payLoanSchema = z.object({
  amount: z.number().positive("Payment amount must be positive").finite(),
})

// ─── Dividends ────────────────────────────────────
export const createDividendSchema = z.object({
  stockId: z.string().min(1, "Stock is required"),
  amount: z.number().positive("Dividend amount must be positive").finite(),
  date: dateString.optional(),
  walletId: z.string().min(1).optional(),
  notes: z.string().max(500).optional(),
})

export const updateDividendSchema = createDividendSchema.partial()

// ─── Admin (user management) ──────────────────────
export const adminUpdateUserSchema = z
  .object({
    role: z.enum(["USER", "ADMIN"]).optional(),
    plan: z.enum(["FREE", "PRO", "PRO_PLUS"]).optional(),
    subscriptionStatus: z.enum(["ACTIVE", "PAST_DUE", "CANCELED", "EXPIRED"]).nullable().optional(),
    // Accept an ISO date string ("2026-10-31" or full datetime) or null/"".
    // Parsed (and rejected when unparseable) in the handler, which returns a
    // dedicated 400 for a bad value.
    currentPeriodEnd: z.string().optional().nullable(),
    // Marks a Pro grant as a free trial (excluded from MRR). Defaults to
    // false whenever the plan/subscription fields are edited.
    isTrial: z.boolean().optional(),
    suspended: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "No fields to update",
  })

export const adminUsersQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  role: z.enum(["USER", "ADMIN"]).optional(),
  plan: z.enum(["FREE", "PRO", "PRO_PLUS"]).optional(),
  subscriptionStatus: z.enum(["ACTIVE", "PAST_DUE", "CANCELED", "EXPIRED"]).optional(),
  suspended: z.enum(["true", "false"]).optional(),
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
})

// ─── Trial Requests ───────────────────────────────
export const trialRequestSchema = z.object({
  // Optional "why I'd like Pro" note shown to the reviewing admin.
  message: z.string().trim().max(500).optional(),
})

export const adminTrialRequestDecisionSchema = z.object({
  status: z.enum(["APPROVED", "DECLINED"], {
    message: "Status must be APPROVED or DECLINED",
  }),
  note: z.string().trim().max(500).optional(),
})

export const adminTrialRequestsQuerySchema = z.object({
  status: z.enum(["PENDING", "APPROVED", "DECLINED"]).optional(),
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
})

// ─── Password Change (self-service) ───────────────
export const changePasswordSchema = z.object({
  // Not required for accounts that don't have a password yet (OAuth-only
  // sign-ups) — there this acts as a first-time "set a password".
  currentPassword: z.string().max(128).optional(),
  newPassword: z.string().min(6, "Password must be at least 6 characters").max(128),
})

// ─── Password Reset ───────────────────────────────
export const forgotPasswordSchema = z.object({
  // Trim + lowercase to match the normalized emails stored at registration
  // (see registerSchema). Without this, a mixed-case address that exists in
  // the database would silently never receive a reset link.
  email: z.string().trim().toLowerCase().email("Invalid email address"),
})

export const resetPasswordSchema = z.object({
  token: z.string().min(1, "Reset token is required"),
  password: z.string().min(6, "Password must be at least 6 characters").max(128),
})

// ─── Budget Template ──────────────────────────────
export const budgetTemplateSchema = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/, "Month must be in YYYY-MM format"),
})

// ─── Budget Plan (50/30/20) ───────────────────────
export const budgetPlanSchema = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/, "Month must be in YYYY-MM format"),
  // When true, the generated plan is written to the user's budgets. Defaults
  // to false so the client can preview the plan before applying it.
  apply: z.boolean().optional(),
})

// ─── AI Budget Plan (admin-only) ──────────────────
export const aiBudgetPlanSchema = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/, "Month must be in YYYY-MM format"),
  // When true, the generated plan is written to the user's budgets. Defaults
  // to false so the client can preview the plan before applying it.
  apply: z.boolean().optional(),
  // Optional maximum total budget the user wants to set for the month.
  // If provided, the AI will constrain the total of all category budgets
  // to not exceed this amount.
  maxTotalBudget: z.number().positive("Max total budget must be positive").finite().optional(),
})

// ─── Form Schemas (for react-hook-form validation) ───
// These use z.string() with .refine() for numeric fields
// since HTML inputs always produce strings.

export const budgetFormSchema = z.object({
  categoryName: z.string().min(1, "Category is required"),
  amount: z
    .string()
    .min(1, "Amount is required")
    .refine((v) => !isNaN(Number(v)) && Number(v) >= 0, "Amount must be 0 or greater"),
  rolloverCap: z.string().optional(),
  canReduce: z.boolean().optional(),
})

export const goldFormSchema = z.object({
  type: z.enum(["BUY", "SELL"], { message: "Type must be BUY or SELL" }),
  weight: z
    .string()
    .min(1, "Weight is required")
    .refine((v) => !isNaN(Number(v)) && Number(v) > 0, "Weight must be a positive number"),
  price: z
    .string()
    .min(1, "Price is required")
    .refine((v) => !isNaN(Number(v)) && Number(v) > 0, "Price must be a positive number"),
  date: z.string().min(1, "Date is required"),
  alreadyOwned: z.boolean().optional(),
  walletId: z.string().optional(),
  notes: z.string().optional(),
})

export const stockSaleFormSchema = z.object({
  symbol: z.string().min(1, "Symbol is required"),
  lots: z
    .string()
    .min(1, "Lots is required")
    .refine((v) => !isNaN(Number(v)) && Number.isInteger(Number(v)) && Number(v) > 0, "Lots must be a positive integer"),
  pricePerLot: z
    .string()
    .min(1, "Sale price is required")
    .refine((v) => !isNaN(Number(v)) && Number(v) > 0, "Sale price must be a positive number"),
  walletId: z.string().min(1, "Wallet is required"),
  date: z.string().min(1, "Date is required"),
  notes: z.string().max(500).optional(),
})

export const recurringFormSchema = z.object({
  type: z.enum(["INCOME", "EXPENSE"]),
  category: z.string().min(1, "Category is required"),
  amount: z
    .string()
    .min(1, "Amount is required")
    .refine((v) => !isNaN(Number(v)) && Number(v) > 0, "Amount must be a positive number"),
  description: z.string().min(1, "Description is required").max(500),
  frequency: z.enum(["WEEKLY", "MONTHLY", "YEARLY"]),
  startDate: z.string().min(1, "Start date is required"),
  endDate: z.string().optional(),
  nextDate: z.string().min(1, "Next date is required"),
  walletId: z.string().min(1, "Wallet is required"),
  savingsGoalId: z.string().optional(),
})

export const savingsFormSchema = z.object({
  type: z.enum(["DEPOSIT", "WITHDRAWAL"], { message: "Type must be DEPOSIT or WITHDRAWAL" }),
  accountName: z.string().min(1, "Account name is required").max(100),
  amount: z
    .string()
    .min(1, "Amount is required")
    .refine((v) => !isNaN(Number(v)) && Number(v) > 0, "Amount must be a positive number"),
  date: z.string().min(1, "Date is required"),
  alreadyOwned: z.boolean().optional(),
  notes: z.string().max(500).optional(),
})

export const categoryFormSchema = z.object({
  name: z.string().min(1, "Name is required").max(50),
  type: z.enum(["INCOME", "EXPENSE"], { message: "Type must be INCOME or EXPENSE" }),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, "Invalid hex color")
    .optional(),
})

export const stockFormSchema = z.object({
  symbol: z.string().min(1, "Symbol is required"),
  name: z.string().min(1, "Name is required").max(200),
  quantity: z
    .string()
    .min(1, "Quantity is required")
    .refine(
      (v) => !isNaN(Number(v)) && Number.isInteger(Number(v)) && Number(v) > 0,
      "Quantity must be a positive integer",
    ),
  buyPrice: z
    .string()
    .min(1, "Buy price is required")
    .refine((v) => !isNaN(Number(v)) && Number(v) > 0, "Buy price must be a positive number"),
  date: z.string().min(1, "Date is required"),
  alreadyOwned: z.boolean().optional(),
  walletId: z.string().optional(),
  notes: z.string().max(500).optional(),
})

export const goalFormSchema = z.object({
  name: z.string().min(1, "Goal name is required").max(100),
  targetAmount: z
    .string()
    .min(1, "Target amount is required")
    .refine((v) => !isNaN(Number(v)) && Number(v) > 0, "Target amount must be a positive number"),
  savedAmount: z.string().optional(),
  targetDate: z.string().optional(),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, "Invalid hex color")
    .optional(),
})

export const loanFormSchema = z.object({
  name: z.string().min(1, "Loan name is required").max(100),
  principal: z
    .string()
    .min(1, "Principal is required")
    .refine((v) => !isNaN(Number(v)) && Number(v) > 0, "Principal must be a positive number"),
  remainingBalance: z
    .string()
    .min(1, "Remaining balance is required")
    .refine((v) => !isNaN(Number(v)) && Number(v) >= 0, "Balance must be zero or positive"),
  interestRate: z.string().optional(),
  monthlyPayment: z.string().optional(),
  startDate: z.string().min(1, "Start date is required"),
  notes: z.string().max(500).optional(),
})

export const dividendFormSchema = z.object({
  stockId: z.string().min(1, "Stock is required"),
  amount: z
    .string()
    .min(1, "Amount is required")
    .refine((v) => !isNaN(Number(v)) && Number(v) > 0, "Amount must be a positive number"),
  date: z.string().min(1, "Date is required"),
  walletId: z.string().optional(),
  notes: z.string().max(500).optional(),
})

export const transactionFormSchema = z.object({
  type: z.enum(["INCOME", "EXPENSE"], { message: "Type must be INCOME or EXPENSE" }),
  category: z.string().min(1, "Category is required"),
  amount: z
    .string()
    .min(1, "Amount is required")
    .refine((v) => !isNaN(Number(v)) && Number(v) > 0, "Amount must be a positive number"),
  description: z.string().min(1, "Description is required").max(500),
  date: z.string().min(1, "Date is required"),
  walletId: z.string().min(1, "Wallet is required"),
})

// ─── Helpers ─────────────────────────────────

/**
 * Safely parse JSON from a request body.
 * Returns either the parsed JSON or a 400 Response.
 */
export async function safeParseBody<T>(
  request: Request,
  schema: z.ZodType<T>,
): Promise<{ data: T } | { error: Response }> {
  try {
    const body = await request.json()
    const result = schema.safeParse(body)

    if (!result.success) {
      const firstIssue = result.error.issues[0]
      return {
        error: Response.json(
          {
            error: firstIssue?.message ?? "Validation failed",
            details: result.error.issues.map((e) => ({
              field: e.path.join("."),
              message: e.message,
            })),
          },
          { status: 400 },
        ),
      }
    }

    return { data: result.data }
  } catch {
    return {
      error: Response.json({ error: "Invalid JSON body" }, { status: 400 }),
    }
  }
}
