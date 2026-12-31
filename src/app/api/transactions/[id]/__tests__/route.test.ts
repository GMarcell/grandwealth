import { describe, it, expect, vi, beforeEach } from "vitest"

const mockAuth = vi.hoisted(() => vi.fn())
const mockTxFindUnique = vi.hoisted(() => vi.fn())
const mockTxUpdate = vi.hoisted(() => vi.fn())
const mockTxDelete = vi.hoisted(() => vi.fn())
const mockGoldUpdate = vi.hoisted(() => vi.fn())
const mockGoldDelete = vi.hoisted(() => vi.fn())
const mockStockUpdate = vi.hoisted(() => vi.fn())
const mockStockDelete = vi.hoisted(() => vi.fn())
const mockStockFindMany = vi.hoisted(() => vi.fn())
const mockSaleUpdate = vi.hoisted(() => vi.fn())
const mockSaleDelete = vi.hoisted(() => vi.fn())
const mockSaleFindMany = vi.hoisted(() => vi.fn())
const mockWalletFindUnique = vi.hoisted(() => vi.fn())

vi.mock("@/lib/auth", () => ({ auth: mockAuth }))
vi.mock("@/lib/prisma", () => ({
  prisma: {
    transaction: {
      findUnique: mockTxFindUnique,
      update: mockTxUpdate,
      delete: mockTxDelete,
    },
    goldDeposit: { update: mockGoldUpdate, delete: mockGoldDelete },
    stock: { update: mockStockUpdate, delete: mockStockDelete, findMany: mockStockFindMany },
    stockSale: { update: mockSaleUpdate, delete: mockSaleDelete, findMany: mockSaleFindMany },
    wallet: { findUnique: mockWalletFindUnique },
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        transaction: { update: mockTxUpdate, delete: mockTxDelete },
        goldDeposit: { update: mockGoldUpdate, delete: mockGoldDelete },
        stock: { update: mockStockUpdate, delete: mockStockDelete },
        stockSale: { update: mockSaleUpdate, delete: mockSaleDelete },
      }),
    ),
  },
}))

const { PATCH, DELETE } = await import("../route")

const baseTx = {
  id: "tx-1",
  userId: "user-1",
  type: "EXPENSE",
  category: "GOLD",
  amount: 5_000_000,
  description: "Buy 5 g gold",
  notes: null,
  date: new Date("2026-01-02"),
  walletId: "w1",
  transferId: null,
  dividendId: null,
  goldDepositId: "gold-1",
  stockId: null,
  stockSaleId: null,
}

function makePatch(body: unknown): Request {
  return new Request("http://localhost/api/transactions/tx-1", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
}

function setupExisting(overrides: Record<string, unknown> = {}) {
  mockAuth.mockResolvedValue({ user: { id: "user-1" } })
  mockTxFindUnique.mockResolvedValue({
    ...baseTx,
    goldDeposit: { id: "gold-1", weightGram: 5, pricePerGram: 1_000_000 },
    stock: null,
    stockSale: null,
    ...overrides,
  })
  mockTxUpdate.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
    ...baseTx,
    ...overrides,
    ...data,
  }))
  mockWalletFindUnique.mockResolvedValue({ id: "w2", userId: "user-1", archived: false })
  mockGoldUpdate.mockResolvedValue({})
  mockGoldDelete.mockResolvedValue({})
  mockStockUpdate.mockResolvedValue({})
  mockStockDelete.mockResolvedValue({})
  mockSaleUpdate.mockResolvedValue({})
  mockSaleDelete.mockResolvedValue({})
  mockStockFindMany.mockResolvedValue([])
  mockSaleFindMany.mockResolvedValue([])
}

describe("PATCH /api/transactions/[id] — linked asset sync", () => {
  beforeEach(() => vi.clearAllMocks())

  it("asks whether weight or price per gram changes when a gold amount changes", async () => {
    setupExisting()

    const res = await PATCH(makePatch({ amount: 6_000_000 }), {
      params: Promise.resolve({ id: "tx-1" }),
    })
    const body = await res.json()

    expect(res.status).toBe(400)
    expect(body.error).toContain("gold weight or the price per gram")
    expect(mockTxUpdate).not.toHaveBeenCalled()
  })

  it("updates gold weight when WEIGHT is chosen", async () => {
    setupExisting()

    const res = await PATCH(makePatch({ amount: 6_000_000, goldAdjustment: "WEIGHT" }), {
      params: Promise.resolve({ id: "tx-1" }),
    })

    expect(res.status).toBe(200)
    expect(mockGoldUpdate).toHaveBeenCalledWith({
      where: { id: "gold-1" },
      data: expect.objectContaining({
        weightGram: 6,
        pricePerGram: 1_000_000,
        totalAmount: 6_000_000,
      }),
    })
    expect(mockTxUpdate).toHaveBeenCalledWith({
      where: { id: "tx-1" },
      data: expect.objectContaining({ amount: 6_000_000 }),
    })
  })

  it("updates gold price per gram when PRICE_PER_GRAM is chosen", async () => {
    setupExisting()

    const res = await PATCH(
      makePatch({ amount: 6_000_000, goldAdjustment: "PRICE_PER_GRAM" }),
      { params: Promise.resolve({ id: "tx-1" }) },
    )

    expect(res.status).toBe(200)
    expect(mockGoldUpdate).toHaveBeenCalledWith({
      where: { id: "gold-1" },
      data: expect.objectContaining({
        weightGram: 5,
        pricePerGram: 1_200_000,
        totalAmount: 6_000_000,
      }),
    })
  })

  it("blocks a type or category change on a linked transaction", async () => {
    setupExisting()

    const res = await PATCH(makePatch({ type: "INCOME" }), {
      params: Promise.resolve({ id: "tx-1" }),
    })

    expect(res.status).toBe(400)
    expect(mockTxUpdate).not.toHaveBeenCalled()
  })

  it("recalculates the stock buy price from the lots on an exact amount", async () => {
    setupExisting({
      category: "STOCKS",
      goldDepositId: null,
      stockId: "stock-1",
      goldDeposit: null,
      stock: { id: "stock-1", quantity: 4, symbol: "BBCA" },
    })

    const res = await PATCH(makePatch({ amount: 4_400_000 }), {
      params: Promise.resolve({ id: "tx-1" }),
    })

    expect(res.status).toBe(200)
    expect(mockStockUpdate).toHaveBeenCalledWith({
      where: { id: "stock-1" },
      data: expect.objectContaining({ buyPrice: 1_100_000 }),
    })
  })

  it("rejects a stock amount that does not divide exactly across the lots", async () => {
    setupExisting({
      category: "STOCKS",
      goldDepositId: null,
      stockId: "stock-1",
      goldDeposit: null,
      stock: { id: "stock-1", quantity: 3, symbol: "BBCA" },
    })

    const res = await PATCH(makePatch({ amount: 4_400_000 }), {
      params: Promise.resolve({ id: "tx-1" }),
    })

    expect(res.status).toBe(400)
    expect(mockStockUpdate).not.toHaveBeenCalled()
    expect(mockTxUpdate).not.toHaveBeenCalled()
  })

  it("recalculates the stock sale price from the lots", async () => {
    setupExisting({
      type: "INCOME",
      category: "INVESTMENT",
      goldDepositId: null,
      stockSaleId: "sale-1",
      goldDeposit: null,
      stockSale: { id: "sale-1", lots: 2, symbol: "BBCA" },
    })

    const res = await PATCH(makePatch({ amount: 3_000_000 }), {
      params: Promise.resolve({ id: "tx-1" }),
    })

    expect(res.status).toBe(200)
    expect(mockSaleUpdate).toHaveBeenCalledWith({
      where: { id: "sale-1" },
      data: expect.objectContaining({ pricePerLot: 1_500_000 }),
    })
  })
})

describe("DELETE /api/transactions/[id] — linked asset delete", () => {
  beforeEach(() => vi.clearAllMocks())

  it("deletes both the linked transaction and the gold record", async () => {
    setupExisting()

    const res = await DELETE(new Request("http://localhost/api/transactions/tx-1"), {
      params: Promise.resolve({ id: "tx-1" }),
    })

    expect(res.status).toBe(200)
    expect(mockTxDelete).toHaveBeenCalledWith({ where: { id: "tx-1" } })
    expect(mockGoldDelete).toHaveBeenCalledWith({ where: { id: "gold-1" } })
  })

  it("deletes both the linked transaction and the stock sale", async () => {
    setupExisting({
      type: "INCOME",
      category: "INVESTMENT",
      goldDepositId: null,
      stockSaleId: "sale-1",
    })

    const res = await DELETE(new Request("http://localhost/api/transactions/tx-1"), {
      params: Promise.resolve({ id: "tx-1" }),
    })

    expect(res.status).toBe(200)
    expect(mockTxDelete).toHaveBeenCalledWith({ where: { id: "tx-1" } })
    expect(mockSaleDelete).toHaveBeenCalledWith({ where: { id: "sale-1" } })
  })
})
