import { describe, it, expect, vi, beforeEach } from "vitest"

const mockAuth = vi.hoisted(() => vi.fn())
const mockFindUser = vi.hoisted(() => vi.fn())
const mockFindWallet = vi.hoisted(() => vi.fn())
const mockStockFindMany = vi.hoisted(() => vi.fn())
const mockSaleFindMany = vi.hoisted(() => vi.fn())
const mockSaleCreate = vi.hoisted(() => vi.fn())
const mockRateLimit = vi.hoisted(() => vi.fn())

vi.mock("@/lib/auth", () => ({ auth: mockAuth }))
vi.mock("@/lib/rate-limit", () => ({ rateLimit: mockRateLimit }))
vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: mockFindUser },
    wallet: { findUnique: mockFindWallet },
    stock: { findMany: mockStockFindMany },
    stockSale: { findMany: mockSaleFindMany, create: mockSaleCreate },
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
  return new Request("http://localhost/api/stocks/sales", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
}

const baseBody = { symbol: "BBCA", lots: 2, pricePerLot: 1_200_000, walletId: "w1" }

function setupMocks() {
  mockAuth.mockResolvedValue({ user: { id: "user-1" } })
  mockFindUser.mockResolvedValue(PRO_USER)
  mockRateLimit.mockResolvedValue({ allowed: true })
  mockFindWallet.mockResolvedValue({ id: "w1", userId: "user-1", archived: false })
  mockStockFindMany.mockResolvedValue([
    { id: "buy-1", symbol: "BBCA", name: "Bank Central Asia", quantity: 5, buyPrice: 1_000_000 },
  ])
  mockSaleFindMany.mockResolvedValue([])
  mockSaleCreate.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
    id: "sale-1",
    ...data,
    date: data.date as Date,
  }))
}

describe("POST /api/stocks/sales — wallet links", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setupMocks()
  })

  it("requires a wallet", async () => {
    const res = await POST(
      makeRequest({ symbol: "BBCA", lots: 2, pricePerLot: 1_200_000 }),
    )

    expect(res.status).toBe(400)
    expect(mockSaleCreate).not.toHaveBeenCalled()
  })

  it("rejects a wallet that is not owned by the user", async () => {
    mockFindWallet.mockResolvedValue(null)
    const res = await POST(makeRequest(baseBody))

    expect(res.status).toBe(404)
    expect(mockSaleCreate).not.toHaveBeenCalled()
  })

  it("saves the sale with the selected wallet", async () => {
    const res = await POST(makeRequest(baseBody))
    const body = await res.json()

    expect(res.status).toBe(201)
    expect(mockSaleCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ walletId: "w1", lots: 2, pricePerLot: 1_200_000 }),
    })
    expect(body.walletId).toBe("w1")
    expect(body.proceeds).toBe(2_400_000)
  })

  it("rejects selling more lots than held", async () => {
    const res = await POST(makeRequest({ ...baseBody, lots: 6 }))
    const body = await res.json()

    expect(res.status).toBe(400)
    expect(body.error).toContain("only 5 lots held")
    expect(mockSaleCreate).not.toHaveBeenCalled()
  })

  it("does not create an income or expense transaction", async () => {
    // The prisma mock has no transaction model, so any transaction write
    // would throw and return 500.
    const res = await POST(makeRequest(baseBody))
    expect(res.status).toBe(201)
  })
})
