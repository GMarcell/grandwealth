import { describe, it, expect, vi, beforeEach } from "vitest"

const mockAuth = vi.hoisted(() => vi.fn())
const mockFindUser = vi.hoisted(() => vi.fn())
const mockFindWallet = vi.hoisted(() => vi.fn())
const mockStockFindMany = vi.hoisted(() => vi.fn())
const mockStockCount = vi.hoisted(() => vi.fn())
const mockStockCreate = vi.hoisted(() => vi.fn())
const mockTransactionCreate = vi.hoisted(() => vi.fn())
const mockStockSaleFindMany = vi.hoisted(() => vi.fn())
const mockFetchStockPrice = vi.hoisted(() => vi.fn())
const mockRateLimit = vi.hoisted(() => vi.fn())
const mockGetRateLimitKey = vi.hoisted(() => vi.fn())

vi.mock("@/lib/auth", () => ({ auth: mockAuth }))
vi.mock("@/lib/prices", () => ({ fetchStockPrice: mockFetchStockPrice }))
vi.mock("@/lib/rate-limit", () => ({
  rateLimit: mockRateLimit,
  getRateLimitKey: mockGetRateLimitKey,
}))
vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: mockFindUser },
    wallet: { findUnique: mockFindWallet },
    stock: {
      findMany: mockStockFindMany,
      count: mockStockCount,
      create: mockStockCreate,
    },
    stockSale: { findMany: mockStockSaleFindMany },
    transaction: { create: mockTransactionCreate },
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        stock: { create: mockStockCreate },
        transaction: { create: mockTransactionCreate },
      }),
    ),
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

function makeRequest(body: unknown): Request {
  return new Request("http://localhost/api/stocks", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
}

const baseBody = {
  symbol: "BBCA",
  name: "Bank Central Asia",
  quantity: 2,
  buyPrice: 1_000_000,
}

function setupMocks() {
  mockAuth.mockResolvedValue({ user: { id: "user-1" } })
  mockFindUser.mockResolvedValue(PRO_USER)
  mockFindWallet.mockResolvedValue({ id: "w1", userId: "user-1", archived: false })
  mockRateLimit.mockResolvedValue({ allowed: true })
  mockFetchStockPrice.mockResolvedValue(null)
  mockTransactionCreate.mockResolvedValue({ id: "tx-1" })
  mockStockCreate.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
    id: "stock-1",
    ...data,
    currentPrice: null,
    lastPriceUpdated: null,
    date: data.date as Date,
  }))
}

describe("POST /api/stocks — wallet links", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setupMocks()
  })

  it("requires a wallet for a normal buy", async () => {
    const res = await POST(makeRequest(baseBody))
    const body = await res.json()

    expect(res.status).toBe(400)
    expect(body.error).toBe("Wallet is required")
    expect(mockStockCreate).not.toHaveBeenCalled()
  })

  it("rejects a wallet that does not belong to the user", async () => {
    mockFindWallet.mockResolvedValue(null)
    const res = await POST(makeRequest({ ...baseBody, walletId: "someone-else" }))

    expect(res.status).toBe(404)
    expect(mockStockCreate).not.toHaveBeenCalled()
  })

  it("rejects an archived wallet", async () => {
    mockFindWallet.mockResolvedValue({ id: "w1", userId: "user-1", archived: true })
    const res = await POST(makeRequest({ ...baseBody, walletId: "w1" }))

    expect(res.status).toBe(400)
    expect(mockStockCreate).not.toHaveBeenCalled()
  })

  it("saves the selected wallet on a normal buy", async () => {
    const res = await POST(makeRequest({ ...baseBody, walletId: "w1" }))

    expect(res.status).toBe(201)
    expect(mockStockCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ walletId: "w1", alreadyOwned: false }),
    })
  })

  it("does not need or store a wallet for alreadyOwned stock", async () => {
    const res = await POST(makeRequest({ ...baseBody, alreadyOwned: true }))
    const body = await res.json()

    expect(res.status).toBe(201)
    expect(mockFindWallet).not.toHaveBeenCalled()
    expect(mockStockCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ walletId: null, alreadyOwned: true }),
    })
    expect(body.walletId).toBeNull()
  })

  it("creates one linked expense transaction for a normal buy", async () => {
    const res = await POST(makeRequest({ ...baseBody, walletId: "w1" }))
    expect(res.status).toBe(201)
    expect(mockTransactionCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        type: "EXPENSE",
        category: "STOCKS",
        amount: 2_000_000,
        walletId: "w1",
        stockId: "stock-1",
      }),
    })
  })

  it("creates no transaction for alreadyOwned stock", async () => {
    const res = await POST(makeRequest({ ...baseBody, alreadyOwned: true }))
    expect(res.status).toBe(201)
    expect(mockTransactionCreate).not.toHaveBeenCalled()
  })
})
