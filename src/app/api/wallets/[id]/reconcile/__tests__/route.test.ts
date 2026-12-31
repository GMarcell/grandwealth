import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"

const mockAuth = vi.hoisted(() => vi.fn())
const mockRateLimit = vi.hoisted(() => vi.fn())
const mockWalletFind = vi.hoisted(() => vi.fn())
const mockTxFind = vi.hoisted(() => vi.fn())
const mockGoldFind = vi.hoisted(() => vi.fn())
const mockStockFind = vi.hoisted(() => vi.fn())
const mockSaleFind = vi.hoisted(() => vi.fn())
const mockTransferFind = vi.hoisted(() => vi.fn())
const mockEntryFind = vi.hoisted(() => vi.fn())
const mockEntryCreate = vi.hoisted(() => vi.fn())

vi.mock("@/lib/auth", () => ({ auth: mockAuth }))
vi.mock("@/lib/rate-limit", () => ({
  rateLimit: mockRateLimit,
  getRateLimitKey: vi.fn(() => "ip"),
}))
vi.mock("@/lib/prisma", () => ({
  prisma: {
    wallet: { findUnique: mockWalletFind },
    transaction: { findMany: mockTxFind },
    goldDeposit: { findMany: mockGoldFind },
    stock: { findMany: mockStockFind },
    stockSale: { findMany: mockSaleFind },
    transfer: { findMany: mockTransferFind },
    walletEntry: { findMany: mockEntryFind, create: mockEntryCreate },
    idempotencyKey: {
      findUnique: vi.fn(),
      create: vi.fn(),
      deleteMany: vi.fn(),
    },
  },
}))

const { GET, POST } = await import("../route")

const WALLET = {
  id: "w1",
  name: "BCA",
  type: "BANK",
  openingBalance: 1_000_000,
  archived: false,
  userId: "user-1",
}

function context(id = "w1") {
  return { params: Promise.resolve({ id }) }
}

function getPreview(query: string) {
  return GET(
    new Request(`http://localhost/api/wallets/w1/reconcile?${query}`),
    context(),
  )
}

function postConfirm(body: unknown) {
  return POST(
    new Request("http://localhost/api/wallets/w1/reconcile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    context(),
  )
}

let createdEntries: Array<Record<string, unknown>> = []

beforeEach(() => {
  vi.clearAllMocks()
  createdEntries = []
  mockAuth.mockResolvedValue({ user: { id: "user-1" } })
  mockRateLimit.mockResolvedValue({ allowed: true, resetTime: Date.now() + 60_000 })
  mockWalletFind.mockResolvedValue(WALLET)
  mockTxFind.mockResolvedValue([])
  mockGoldFind.mockResolvedValue([])
  mockStockFind.mockResolvedValue([])
  mockSaleFind.mockResolvedValue([])
  mockTransferFind.mockResolvedValue([])
  mockEntryFind.mockImplementation(async () => createdEntries)
  mockEntryCreate.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
    const entry = {
      id: "adj-1",
      ...data,
      createdAt: new Date("2026-12-31T01:00:00.000Z"),
    }
    createdEntries.push(entry)
    return entry
  })
})

afterEach(() => vi.useRealTimers())

describe("GET /api/wallets/[id]/reconcile — preview", () => {
  it("requires authentication and ownership", async () => {
    mockAuth.mockResolvedValueOnce(null)
    expect((await getPreview("date=2026-12-30&realBalance=1200000")).status).toBe(401)

    mockWalletFind.mockResolvedValueOnce({ ...WALLET, userId: "user-2" })
    expect((await getPreview("date=2026-12-30&realBalance=1200000")).status).toBe(404)
  })

  it("previews the difference between recorded and real balances", async () => {
    const res = await getPreview("date=2026-12-30&realBalance=1250000")
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body).toMatchObject({
      walletId: "w1",
      walletName: "BCA",
      date: "2026-12-30",
      recordedBalance: 1_000_000,
      realBalance: 1_250_000,
      difference: 250_000,
      hasDifference: true,
      canConfirm: true,
    })
  })

  it("uses the full WIB day and excludes records on the next WIB day", async () => {
    mockTxFind.mockResolvedValue([
      {
        walletId: "w1",
        type: "INCOME",
        amount: 200_000,
        date: new Date("2026-12-30T16:30:00.000Z"), // 23:30 WIB on Dec 30
      },
      {
        walletId: "w1",
        type: "EXPENSE",
        amount: 50_000,
        date: new Date("2026-12-30T17:30:00.000Z"), // 00:30 WIB on Dec 31
      },
    ])

    const res = await getPreview("date=2026-12-30&realBalance=1100000")
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body.recordedBalance).toBe(1_200_000)
    expect(body.difference).toBe(-100_000)
  })

  it("rejects future dates and archived wallets", async () => {
    expect((await getPreview("date=2999-01-01&realBalance=1000000")).status).toBe(400)

    mockWalletFind.mockResolvedValueOnce({ ...WALLET, archived: true })
    expect((await getPreview("date=2026-12-30&realBalance=1200000")).status).toBe(400)
  })

  it("rejects invalid dates and non-numeric balances", async () => {
    expect((await getPreview("date=2026-02-30&realBalance=1000000")).status).toBe(400)
    expect((await getPreview("date=2026-12-30&realBalance=abc")).status).toBe(400)
    expect((await getPreview("date=2026-12-30")).status).toBe(400)
  })
})

describe("POST /api/wallets/[id]/reconcile — confirm", () => {
  const validBody = {
    date: "2026-12-30",
    realBalance: 1_250_000,
    expectedRecordedBalance: 1_000_000,
    note: "Matched bank statement",
  }

  it("records one adjustment with the previewed values", async () => {
    const res = await postConfirm(validBody)
    const body = await res.json()

    expect(res.status).toBe(201)
    expect(body.recordedBalance).toBe(1_000_000)
    expect(body.realBalance).toBe(1_250_000)
    expect(body.difference).toBe(250_000)
    expect(body.balance).toBe(1_250_000)
    expect(mockEntryCreate).toHaveBeenCalledWith({
      data: {
        walletId: "w1",
        amount: 250_000,
        date: new Date("2026-12-30T05:00:00.000Z"),
        kind: "RECONCILIATION",
        recordedBalance: 1_000_000,
        realBalance: 1_250_000,
        note: "Matched bank statement",
      },
    })
  })

  it("allows a zero or negative real balance", async () => {
    const res = await postConfirm({
      ...validBody,
      realBalance: -100_000,
    })
    expect(res.status).toBe(201)
    expect(mockEntryCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ amount: -1_100_000, realBalance: -100_000 }),
    })
  })

  it("rejects a stale preview when the recorded balance changed", async () => {
    mockTxFind.mockResolvedValue([
      {
        walletId: "w1",
        type: "EXPENSE",
        amount: 100_000,
        date: new Date("2026-12-30T03:00:00.000Z"),
      },
    ])

    const res = await postConfirm(validBody)
    const body = await res.json()

    expect(res.status).toBe(409)
    expect(body.error).toContain("Preview the balance again")
    expect(mockEntryCreate).not.toHaveBeenCalled()
  })

  it("rejects confirmation when there is no difference", async () => {
    const res = await postConfirm({ ...validBody, realBalance: 1_000_000 })

    expect(res.status).toBe(400)
    expect(mockEntryCreate).not.toHaveBeenCalled()
  })

  it("rejects archived wallets before creating anything", async () => {
    mockWalletFind.mockResolvedValue({ ...WALLET, archived: true })
    const res = await postConfirm(validBody)

    expect(res.status).toBe(400)
    expect(mockEntryCreate).not.toHaveBeenCalled()
  })

  it("rejects future dates", async () => {
    const res = await postConfirm({ ...validBody, date: "2999-01-01" })

    expect(res.status).toBe(400)
    expect(mockEntryCreate).not.toHaveBeenCalled()
  })

  it("returns 404 for another user's wallet", async () => {
    mockWalletFind.mockResolvedValue({ ...WALLET, userId: "user-2" })
    const res = await postConfirm(validBody)

    expect(res.status).toBe(404)
    expect(mockEntryCreate).not.toHaveBeenCalled()
  })
})
