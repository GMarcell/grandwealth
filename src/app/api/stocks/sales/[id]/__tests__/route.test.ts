import { describe, it, expect, vi, beforeEach } from "vitest"

const mockAuth = vi.hoisted(() => vi.fn())
const mockFindUser = vi.hoisted(() => vi.fn())
const mockFindWallet = vi.hoisted(() => vi.fn())
const mockSaleFindUnique = vi.hoisted(() => vi.fn())
const mockSaleFindMany = vi.hoisted(() => vi.fn())
const mockSaleUpdate = vi.hoisted(() => vi.fn())
const mockSaleDelete = vi.hoisted(() => vi.fn())
const mockStockFindMany = vi.hoisted(() => vi.fn())
const mockTransactionCreate = vi.hoisted(() => vi.fn())
const mockTransactionUpdate = vi.hoisted(() => vi.fn())
const mockTransactionDelete = vi.hoisted(() => vi.fn())

vi.mock("@/lib/auth", () => ({ auth: mockAuth }))
vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: mockFindUser },
    wallet: { findUnique: mockFindWallet },
    stock: { findMany: mockStockFindMany },
    stockSale: {
      findUnique: mockSaleFindUnique,
      findMany: mockSaleFindMany,
      update: mockSaleUpdate,
      delete: mockSaleDelete,
    },
    transaction: {
      create: mockTransactionCreate,
      update: mockTransactionUpdate,
      delete: mockTransactionDelete,
    },
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        stockSale: { update: mockSaleUpdate, delete: mockSaleDelete },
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
  return new Request("http://localhost/api/stocks/sales/sale-1", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
}

const existing = {
  id: "sale-1",
  userId: "user-1",
  symbol: "BBCA",
  name: "Bank Central Asia",
  lots: 2,
  pricePerLot: 1_200_000,
  date: new Date("2026-01-03"),
  notes: null,
  walletId: "w1",
}

function setupMocks() {
  mockAuth.mockResolvedValue({ user: { id: "user-1" } })
  mockFindUser.mockResolvedValue(PRO_USER)
  mockFindWallet.mockResolvedValue({ id: "w1", userId: "user-1", archived: true })
  mockSaleFindUnique.mockResolvedValue(existing)
  mockSaleFindMany.mockResolvedValue([existing])
  mockStockFindMany.mockResolvedValue([
    { id: "buy-1", symbol: "BBCA", name: "Bank Central Asia", quantity: 5, buyPrice: 1_000_000 },
  ])
  mockSaleUpdate.mockImplementation(
    async ({ data }: { data: Record<string, unknown> }) => ({ ...existing, ...data }),
  )
  mockSaleDelete.mockResolvedValue(existing)
  mockTransactionCreate.mockResolvedValue({ id: "tx-1" })
  mockTransactionUpdate.mockResolvedValue({ id: "tx-1" })
  mockTransactionDelete.mockResolvedValue({ id: "tx-1" })
}

describe("PATCH/DELETE /api/stocks/sales/[id] — wallet links", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setupMocks()
  })

  it("moves the sale to another wallet on edit", async () => {
    mockFindWallet.mockResolvedValue({ id: "w2", userId: "user-1", archived: false })
    const res = await PATCH(makePatch({ walletId: "w2" }), {
      params: Promise.resolve({ id: "sale-1" }),
    })

    expect(res.status).toBe(200)
    expect(mockSaleUpdate).toHaveBeenCalledWith({
      where: { id: "sale-1" },
      data: expect.objectContaining({ walletId: "w2" }),
    })
  })

  it("allows keeping the sale on its archived wallet", async () => {
    const res = await PATCH(makePatch({ walletId: "w1" }), {
      params: Promise.resolve({ id: "sale-1" }),
    })

    expect(res.status).toBe(200)
    expect(mockSaleUpdate).toHaveBeenCalled()
  })

  it("rejects an archived wallet when moving the sale", async () => {
    mockFindWallet.mockResolvedValue({ id: "w2", userId: "user-1", archived: true })
    const res = await PATCH(makePatch({ walletId: "w2" }), {
      params: Promise.resolve({ id: "sale-1" }),
    })

    expect(res.status).toBe(400)
    expect(mockSaleUpdate).not.toHaveBeenCalled()
  })

  it("deletes the sale so its wallet credit is removed", async () => {
    const res = await DELETE(new Request("http://localhost/api/stocks/sales/sale-1"), {
      params: Promise.resolve({ id: "sale-1" }),
    })

    expect(res.status).toBe(200)
    expect(mockSaleDelete).toHaveBeenCalledWith({ where: { id: "sale-1" } })
  })
})
