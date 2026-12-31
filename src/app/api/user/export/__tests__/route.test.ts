import { describe, it, expect, vi, beforeEach } from "vitest"

const mockAuth = vi.hoisted(() => vi.fn())
const mockRateLimit = vi.hoisted(() => vi.fn())
const mockUserFind = vi.hoisted(() => vi.fn())
const mockWalletEntryFindMany = vi.hoisted(() => vi.fn())

vi.mock("@/lib/auth", () => ({ auth: mockAuth }))
vi.mock("@/lib/rate-limit", () => ({
  rateLimit: mockRateLimit,
  getRateLimitKey: vi.fn(() => "user:user-1"),
}))
vi.mock("@/lib/prisma", () => {
  const emptyFindMany = vi.fn().mockResolvedValue([])
  return {
    prisma: {
      user: { findUnique: mockUserFind },
      transaction: { findMany: emptyFindMany },
      category: { findMany: emptyFindMany },
      budget: { findMany: emptyFindMany },
      goldDeposit: { findMany: emptyFindMany },
      stock: { findMany: emptyFindMany },
      loan: { findMany: emptyFindMany },
      recurringTransaction: { findMany: emptyFindMany },
      monthlyAnalysis: { findMany: emptyFindMany },
      aiUsage: { findMany: emptyFindMany },
      trialRequest: { findMany: emptyFindMany },
      wallet: { findMany: emptyFindMany },
      transfer: { findMany: emptyFindMany },
      stockSale: { findMany: emptyFindMany },
      walletEntry: { findMany: mockWalletEntryFindMany },
    },
  }
})

const { GET } = await import("../route")

beforeEach(() => {
  vi.clearAllMocks()
  mockAuth.mockResolvedValue({ user: { id: "user-1" } })
  mockRateLimit.mockResolvedValue({ allowed: true, resetTime: Date.now() + 60_000 })
  mockUserFind.mockResolvedValue({
    id: "user-1",
    name: "Test",
    email: "test@example.com",
  })
  mockWalletEntryFindMany.mockResolvedValue([])
})

describe("GET /api/user/export — wallet adjustments", () => {
  it("includes reconciliation adjustments and their new fields", async () => {
    mockWalletEntryFindMany.mockResolvedValue([
      {
        id: "adj-1",
        amount: 250_000,
        date: new Date("2026-12-30T05:00:00.000Z"),
        walletId: "w1",
        kind: "RECONCILIATION",
        recordedBalance: 1_000_000,
        realBalance: 1_250_000,
        note: "Matched bank statement",
        createdAt: new Date("2026-12-31T01:00:00.000Z"),
      },
      {
        id: "migrated-1",
        amount: 500_000,
        date: new Date("2026-01-01T00:00:00.000Z"),
        walletId: "w2",
        kind: "MIGRATED_SAVINGS",
        recordedBalance: null,
        realBalance: null,
        note: null,
        createdAt: new Date("2026-12-30T01:00:00.000Z"),
      },
    ])

    const res = await GET(new Request("http://localhost/api/user/export"))
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(mockWalletEntryFindMany).toHaveBeenCalledWith({
      where: { wallet: { userId: "user-1" } },
      orderBy: [{ date: "asc" }, { id: "asc" }],
    })
    expect(body.walletEntries).toHaveLength(2)
    expect(body.walletEntries[0]).toMatchObject({
      id: "adj-1",
      kind: "RECONCILIATION",
      recordedBalance: 1_000_000,
      realBalance: 1_250_000,
      note: "Matched bank statement",
      amount: 250_000,
      walletId: "w1",
    })
    expect(body.walletEntries[1]).toMatchObject({
      id: "migrated-1",
      kind: "MIGRATED_SAVINGS",
      recordedBalance: null,
      realBalance: null,
      note: null,
    })
  })
})
