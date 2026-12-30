import { describe, it, expect, vi, beforeEach } from "vitest"

const mockAuth = vi.hoisted(() => vi.fn())
const mockFindUser = vi.hoisted(() => vi.fn())
const mockFindWallet = vi.hoisted(() => vi.fn())
const mockStockFindUnique = vi.hoisted(() => vi.fn())
const mockDividendFindUnique = vi.hoisted(() => vi.fn())
const mockDividendFindMany = vi.hoisted(() => vi.fn())
const mockDividendDelete = vi.hoisted(() => vi.fn())
const mockDividendCreate = vi.hoisted(() => vi.fn())
const mockDividendUpdate = vi.hoisted(() => vi.fn())
const mockTransactionCreate = vi.hoisted(() => vi.fn())
const mockTransactionUpdate = vi.hoisted(() => vi.fn())
const mockTransaction = vi.hoisted(() => vi.fn())
const mockRateLimit = vi.hoisted(() => vi.fn())

vi.mock("@/lib/auth", () => ({ auth: mockAuth }))
vi.mock("@/lib/rate-limit", () => ({ rateLimit: mockRateLimit }))
vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: mockFindUser },
    wallet: { findUnique: mockFindWallet },
    stock: { findUnique: mockStockFindUnique },
    dividend: {
      findUnique: mockDividendFindUnique,
      findMany: mockDividendFindMany,
      create: mockDividendCreate,
      update: mockDividendUpdate,
      delete: mockDividendDelete,
    },
    $transaction: mockTransaction,
  },
}))

const PRO_USER = {
  role: "USER",
  plan: "PRO",
  subscriptionStatus: "ACTIVE",
  currentPeriodEnd: null,
  suspended: false,
}

const { POST } = await import("../route")
const { PATCH, DELETE } = await import("../[id]/route")

const stock = {
  id: "stock-1",
  userId: "user-1",
  symbol: "BBCA",
  name: "Bank Central Asia",
}

function setupMocks() {
  mockAuth.mockResolvedValue({ user: { id: "user-1" } })
  mockFindUser.mockResolvedValue(PRO_USER)
  mockRateLimit.mockResolvedValue({ allowed: true })
  mockFindWallet.mockResolvedValue({ id: "w2", userId: "user-1", archived: false })
  mockStockFindUnique.mockResolvedValue(stock)
  mockDividendCreate.mockImplementation(
    async ({ data }: { data: Record<string, unknown> }) => ({
      id: "div-1",
      ...data,
      date: data.date as Date,
    }),
  )
  mockDividendUpdate.mockImplementation(
    async ({ data }: { data: Record<string, unknown> }) => ({
      id: "div-1",
      stockId: "stock-1",
      amount: 500,
      date: new Date("2026-01-05"),
      notes: null,
      userId: "user-1",
      walletId: "w1",
      ...data,
      stock,
    }),
  )
  mockDividendDelete.mockResolvedValue({ id: "div-1" })
  mockTransaction.mockImplementation(
    async (cb: (tx: Record<string, unknown>) => Promise<unknown>) =>
      cb({
        dividend: { create: mockDividendCreate, update: mockDividendUpdate },
        transaction: { create: mockTransactionCreate, update: mockTransactionUpdate },
      }),
  )
}

describe("POST /api/dividends — wallet income", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setupMocks()
  })

  it("requires a wallet", async () => {
    const res = await POST(
      new Request("http://localhost/api/dividends", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stockId: "stock-1", amount: 500 }),
      }),
    )

    expect(res.status).toBe(400)
    expect(mockDividendCreate).not.toHaveBeenCalled()
  })

  it("adds the dividend as one income transaction in the selected wallet", async () => {
    const res = await POST(
      new Request("http://localhost/api/dividends", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stockId: "stock-1", amount: 500, walletId: "w2" }),
      }),
    )

    expect(res.status).toBe(201)
    expect(mockDividendCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ walletId: "w2", amount: 500 }),
    })
    expect(mockTransactionCreate).toHaveBeenCalledTimes(1)
    expect(mockTransactionCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        type: "INCOME",
        category: "DIVIDEND",
        amount: 500,
        walletId: "w2",
        dividendId: "div-1",
      }),
    })
  })
})

describe("PATCH /api/dividends/[id] — no past or duplicate wallet effects", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setupMocks()
  })

  it("does not add a past dividend to a wallet on edit", async () => {
    mockDividendFindUnique.mockResolvedValue({
      id: "div-1",
      userId: "user-1",
      stockId: "stock-1",
      amount: 500,
      date: new Date("2025-12-01"),
      notes: null,
      walletId: null,
      stock,
      transaction: null,
    })

    const res = await PATCH(
      new Request("http://localhost/api/dividends/div-1", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: 600, walletId: "w2" }),
      }),
      { params: Promise.resolve({ id: "div-1" }) },
    )

    expect(res.status).toBe(200)
    expect(mockFindWallet).not.toHaveBeenCalled()
    expect(mockTransactionCreate).not.toHaveBeenCalled()
    expect(mockTransactionUpdate).not.toHaveBeenCalled()
    expect(mockDividendUpdate).toHaveBeenCalledWith({
      where: { id: "div-1" },
      data: expect.not.objectContaining({ walletId: "w2" }),
      include: { stock: { select: { symbol: true, name: true } } },
    })
  })

  it("updates the linked income transaction instead of creating a duplicate", async () => {
    mockDividendFindUnique.mockResolvedValue({
      id: "div-1",
      userId: "user-1",
      stockId: "stock-1",
      amount: 500,
      date: new Date("2026-01-05"),
      notes: null,
      walletId: "w1",
      stock,
      transaction: { id: "tx-1" },
    })

    const res = await PATCH(
      new Request("http://localhost/api/dividends/div-1", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: 700, walletId: "w2" }),
      }),
      { params: Promise.resolve({ id: "div-1" }) },
    )

    expect(res.status).toBe(200)
    expect(mockTransactionCreate).not.toHaveBeenCalled()
    expect(mockTransactionUpdate).toHaveBeenCalledWith({
      where: { id: "tx-1" },
      data: expect.objectContaining({
        type: "INCOME",
        category: "DIVIDEND",
        amount: 700,
        walletId: "w2",
      }),
    })
  })

  it("deletes the dividend; the database removes its linked transaction", async () => {
    mockDividendFindUnique.mockResolvedValue({
      id: "div-1",
      userId: "user-1",
      stockId: "stock-1",
      amount: 500,
      date: new Date("2026-01-05"),
      notes: null,
      walletId: "w1",
      stock,
      transaction: { id: "tx-1" },
    })

    const res = await DELETE(
      new Request("http://localhost/api/dividends/div-1", { method: "DELETE" }),
      { params: Promise.resolve({ id: "div-1" }) },
    )

    expect(res.status).toBe(200)
    expect(mockDividendDelete).toHaveBeenCalledWith({ where: { id: "div-1" } })
  })
})
