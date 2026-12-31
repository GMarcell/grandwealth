import { describe, it, expect, vi, beforeEach } from "vitest"

const mockAuth = vi.hoisted(() => vi.fn())
const mockWalletFind = vi.hoisted(() => vi.fn())
const mockEntryFindMany = vi.hoisted(() => vi.fn())

vi.mock("@/lib/auth", () => ({ auth: mockAuth }))
vi.mock("@/lib/prisma", () => ({
  prisma: {
    wallet: { findUnique: mockWalletFind },
    walletEntry: { findMany: mockEntryFindMany },
  },
}))

const { GET } = await import("../route")

const WALLET = { id: "w1", name: "BCA", archived: false, userId: "user-1" }

function getAdjustments(walletId = "w1", userId = "user-1") {
  mockAuth.mockResolvedValue({ user: { id: userId } })
  return GET(new Request(`http://localhost/api/wallets/${walletId}/adjustments`), {
    params: Promise.resolve({ id: walletId }),
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  mockWalletFind.mockResolvedValue(WALLET)
  mockEntryFindMany.mockResolvedValue([])
})

describe("GET /api/wallets/[id]/adjustments", () => {
  it("requires authentication", async () => {
    mockAuth.mockResolvedValue(null)
    const res = await GET(
      new Request("http://localhost/api/wallets/w1/adjustments"),
      { params: Promise.resolve({ id: "w1" }) },
    )
    expect(res.status).toBe(401)
  })

  it("returns only reconciliation adjustments with their new fields", async () => {
    mockEntryFindMany.mockResolvedValue([
      {
        id: "adj-1",
        walletId: "w1",
        amount: 250_000,
        date: new Date("2026-12-30T05:00:00.000Z"),
        kind: "RECONCILIATION",
        recordedBalance: 1_000_000,
        realBalance: 1_250_000,
        note: "Matched bank statement",
        createdAt: new Date("2026-12-31T01:00:00.000Z"),
      },
    ])

    const res = await getAdjustments()
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(mockEntryFindMany).toHaveBeenCalledWith({
      where: { walletId: "w1", kind: "RECONCILIATION" },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    })
    expect(body.wallet).toEqual({ id: "w1", name: "BCA", archived: false })
    expect(body.adjustments).toEqual([
      {
        id: "adj-1",
        walletId: "w1",
        amount: 250_000,
        date: "2026-12-30T05:00:00.000Z",
        kind: "RECONCILIATION",
        recordedBalance: 1_000_000,
        realBalance: 1_250_000,
        note: "Matched bank statement",
        createdAt: "2026-12-31T01:00:00.000Z",
      },
    ])
  })

  it("returns 404 for another user's wallet", async () => {
    mockAuth.mockResolvedValue({ user: { id: "user-2" } })
    const res = await GET(new Request("http://localhost/api/wallets/w1/adjustments"), {
      params: Promise.resolve({ id: "w1" }),
    })
    expect(res.status).toBe(404)
    expect(mockEntryFindMany).not.toHaveBeenCalled()
  })
})
