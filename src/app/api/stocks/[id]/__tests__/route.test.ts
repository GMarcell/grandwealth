import { describe, it, expect, vi, beforeEach } from "vitest"

const mockAuth = vi.hoisted(() => vi.fn())
const mockFindUser = vi.hoisted(() => vi.fn())
const mockFindWallet = vi.hoisted(() => vi.fn())
const mockStockFindUnique = vi.hoisted(() => vi.fn())
const mockStockFindMany = vi.hoisted(() => vi.fn())
const mockStockUpdate = vi.hoisted(() => vi.fn())
const mockStockDelete = vi.hoisted(() => vi.fn())
const mockStockSaleFindMany = vi.hoisted(() => vi.fn())
const mockTransactionCreate = vi.hoisted(() => vi.fn())
const mockTransactionUpdate = vi.hoisted(() => vi.fn())
const mockTransactionDelete = vi.hoisted(() => vi.fn())

vi.mock("@/lib/auth", () => ({ auth: mockAuth }))
vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: mockFindUser },
    wallet: { findUnique: mockFindWallet },
    stock: {
      findUnique: mockStockFindUnique,
      findMany: mockStockFindMany,
      update: mockStockUpdate,
      delete: mockStockDelete,
    },
    stockSale: { findMany: mockStockSaleFindMany },
    transaction: {
      create: mockTransactionCreate,
      update: mockTransactionUpdate,
      delete: mockTransactionDelete,
    },
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        stock: { update: mockStockUpdate, delete: mockStockDelete },
        transaction: {
          create: mockTransactionCreate,
          update: mockTransactionUpdate,
          delete: mockTransactionDelete,
        },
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

const { PATCH, DELETE } = await import("../route")

function makePatch(body: unknown): Request {
  return new Request("http://localhost/api/stocks/stock-1", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
}

function makeDelete(): Request {
  return new Request("http://localhost/api/stocks/stock-1", { method: "DELETE" })
}

const existing = {
  id: "stock-1",
  userId: "user-1",
  symbol: "BBCA",
  name: "Bank Central Asia",
  quantity: 2,
  buyPrice: 1_000_000,
  currentPrice: null,
  lastPriceUpdated: null,
  date: new Date("2026-01-02"),
  alreadyOwned: false,
  walletId: "w1",
  notes: null,
}

function setupMocks() {
  mockAuth.mockResolvedValue({ user: { id: "user-1" } })
  mockFindUser.mockResolvedValue(PRO_USER)
  mockFindWallet.mockResolvedValue({ id: "w2", userId: "user-1", archived: false })
  mockStockFindUnique.mockResolvedValue(existing)
  mockStockFindMany.mockResolvedValue([existing])
  mockStockSaleFindMany.mockResolvedValue([])
  mockStockUpdate.mockImplementation(
    async ({ data }: { data: Record<string, unknown> }) => ({ ...existing, ...data }),
  )
  mockStockDelete.mockResolvedValue(existing)
  mockTransactionCreate.mockResolvedValue({ id: "tx-1" })
  mockTransactionUpdate.mockResolvedValue({ id: "tx-1" })
  mockTransactionDelete.mockResolvedValue({ id: "tx-1" })
}

describe("PATCH /api/stocks/[id] — wallet links", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setupMocks()
  })

  it("moves the stock to another wallet on edit", async () => {
    const res = await PATCH(makePatch({ walletId: "w2" }), {
      params: Promise.resolve({ id: "stock-1" }),
    })

    expect(res.status).toBe(200)
    expect(mockStockUpdate).toHaveBeenCalledWith({
      where: { id: "stock-1" },
      data: expect.objectContaining({ walletId: "w2" }),
    })
  })

  it("clears the wallet when alreadyOwned is turned on", async () => {
    const res = await PATCH(makePatch({ alreadyOwned: true }), {
      params: Promise.resolve({ id: "stock-1" }),
    })

    expect(res.status).toBe(200)
    expect(mockFindWallet).not.toHaveBeenCalled()
    expect(mockStockUpdate).toHaveBeenCalledWith({
      where: { id: "stock-1" },
      data: expect.objectContaining({ walletId: null, alreadyOwned: true }),
    })
  })

  it("requires a wallet when alreadyOwned is turned off", async () => {
    mockStockFindUnique.mockResolvedValue({ ...existing, alreadyOwned: true, walletId: null })
    const res = await PATCH(makePatch({ alreadyOwned: false }), {
      params: Promise.resolve({ id: "stock-1" }),
    })

    expect(res.status).toBe(400)
    expect(mockStockUpdate).not.toHaveBeenCalled()
  })

  it("deletes the record so its wallet deduction is removed", async () => {
    const res = await DELETE(makeDelete(), {
      params: Promise.resolve({ id: "stock-1" }),
    })

    expect(res.status).toBe(200)
    expect(mockStockDelete).toHaveBeenCalledWith({ where: { id: "stock-1" } })
  })
})
