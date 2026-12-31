import { describe, it, expect, vi, beforeEach } from "vitest"

// ─── Hoisted mocks (available before module instantiation) ───

const mockAuth = vi.hoisted(() => vi.fn())
const mockFindUnique = vi.hoisted(() => vi.fn())
const mockFindMany = vi.hoisted(() => vi.fn())
const mockUpdate = vi.hoisted(() => vi.fn())
const mockTransactionCreate = vi.hoisted(() => vi.fn())
const mockTransactionUpdate = vi.hoisted(() => vi.fn())
const mockTransactionDelete = vi.hoisted(() => vi.fn())
const mockFindUser = vi.hoisted(() => vi.fn())
const mockFindWallet = vi.hoisted(() => vi.fn())

vi.mock("@/lib/auth", () => ({ auth: mockAuth }))

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: mockFindUser },
    wallet: { findUnique: mockFindWallet },
    goldDeposit: {
      findUnique: mockFindUnique,
      findMany: mockFindMany,
      update: mockUpdate,
    },
    transaction: {
      create: mockTransactionCreate,
      update: mockTransactionUpdate,
      delete: mockTransactionDelete,
    },
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        goldDeposit: { update: mockUpdate },
        transaction: {
          create: mockTransactionCreate,
          update: mockTransactionUpdate,
          delete: mockTransactionDelete,
        },
      }),
    ),
  },
}))

/** Entitled user shape returned by the Pro guard's user lookup. */
const PRO_USER = {
  role: "USER",
  plan: "PRO",
  subscriptionStatus: "ACTIVE",
  currentPeriodEnd: null,
  suspended: false,
}

// Import after mocks
const { PATCH } = await import("../route")

// ─── Helpers ─────────────────────────────────

interface DepositFixture {
  id: string
  type: "BUY" | "SELL"
  weightGram: number
  pricePerGram: number
  totalAmount: number
  date: Date
  notes: string | null
  walletId?: string | null
  alreadyOwned?: boolean
}

const OTHER_BUY: DepositFixture = {
  id: "buy-10",
  type: "BUY",
  weightGram: 10,
  pricePerGram: 1_000_000,
  totalAmount: 10_000_000,
  date: new Date(),
  notes: null,
  walletId: "w1",
}

const SELL_4: DepositFixture = {
  id: "sell-4",
  type: "SELL",
  weightGram: 4,
  pricePerGram: 1_000_000,
  totalAmount: 4_000_000,
  date: new Date(),
  notes: null,
  walletId: "w1",
}

function makeRequest(id: string, body: unknown): Request {
  return new Request(`http://localhost/api/gold/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
}

function setupMocks(existing: DepositFixture, others: DepositFixture[]) {
  mockAuth.mockResolvedValue({ user: { id: "user-1" } })
  mockFindUser.mockResolvedValue(PRO_USER)
  mockFindWallet.mockResolvedValue({ id: "w2", userId: "user-1", archived: false })
  mockFindUnique.mockResolvedValue({ ...existing, userId: "user-1" })
  mockFindMany.mockResolvedValue(others)
  mockUpdate.mockImplementation(
    async (args: { where: { id: string }; data: Record<string, unknown> }) => ({
      ...existing,
      ...args.data,
    }),
  )
  mockTransactionCreate.mockResolvedValue({ id: "tx-1" })
  mockTransactionUpdate.mockResolvedValue({ id: "tx-1" })
  mockTransactionDelete.mockResolvedValue({ id: "tx-1" })
}

// ─── Tests ───────────────────────────────────

describe("PATCH /api/gold/[id] — auth & ownership", () => {
  beforeEach(() => vi.clearAllMocks())

  it("returns 401 when the user is not authenticated", async () => {
    mockAuth.mockResolvedValue(null)

    const res = await PATCH(makeRequest("sell-4", { weightGram: 5 }), {
      params: Promise.resolve({ id: "sell-4" }),
    })
    expect(res.status).toBe(401)
    expect(mockUpdate).not.toHaveBeenCalled()
  })

  it("returns 403 when the user is on the Free plan (gold is Pro-only)", async () => {
    mockAuth.mockResolvedValue({ user: { id: "user-1" } })
    mockFindUser.mockResolvedValue({
      role: "USER",
      plan: "FREE",
      subscriptionStatus: null,
      currentPeriodEnd: null,
      suspended: false,
    })
    mockFindUnique.mockResolvedValue({ ...SELL_4, userId: "user-1" })

    const res = await PATCH(makeRequest("sell-4", { notes: "nope" }), {
      params: Promise.resolve({ id: "sell-4" }),
    })
    const body = await res.json()

    expect(res.status).toBe(403)
    expect(body.error).toBe("Pro subscription required")
    expect(mockUpdate).not.toHaveBeenCalled()
  })

  it("returns 404 when the record is not found or not owned", async () => {
    mockAuth.mockResolvedValue({ user: { id: "user-1" } })
    mockFindUser.mockResolvedValue(PRO_USER)
    mockFindUnique.mockResolvedValue(null)

    const res = await PATCH(makeRequest("sell-4", { weightGram: 5 }), {
      params: Promise.resolve({ id: "sell-4" }),
    })
    expect(res.status).toBe(404)
  })
})

describe("PATCH /api/gold/[id] — wallet links", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockAuth.mockResolvedValue({ user: { id: "user-1" } })
    mockFindUser.mockResolvedValue(PRO_USER)
  })

  it("moves the record to another wallet on edit", async () => {
    setupMocks(SELL_4, [OTHER_BUY])

    const res = await PATCH(makeRequest("sell-4", { walletId: "w2" }), {
      params: Promise.resolve({ id: "sell-4" }),
    })

    expect(res.status).toBe(200)
    expect(mockFindWallet).toHaveBeenCalledWith({ where: { id: "w2" } })
    expect(mockUpdate).toHaveBeenCalledWith({
      where: { id: "sell-4" },
      data: expect.objectContaining({ walletId: "w2" }),
    })
  })

  it("clears the wallet when alreadyOwned is turned on", async () => {
    setupMocks(SELL_4, [OTHER_BUY])

    const res = await PATCH(makeRequest("sell-4", { alreadyOwned: true }), {
      params: Promise.resolve({ id: "sell-4" }),
    })

    expect(res.status).toBe(200)
    expect(mockFindWallet).not.toHaveBeenCalled()
    expect(mockUpdate).toHaveBeenCalledWith({
      where: { id: "sell-4" },
      data: expect.objectContaining({ walletId: null, alreadyOwned: true }),
    })
  })
})

describe("PATCH /api/gold/[id] — oversell protection", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockAuth.mockResolvedValue({ user: { id: "user-1" } })
  })

  it("allows editing notes without checking holdings", async () => {
    setupMocks(SELL_4, [OTHER_BUY])
    mockFindMany.mockClear() // should not be called for notes-only edits

    const res = await PATCH(makeRequest("sell-4", { notes: "updated" }), {
      params: Promise.resolve({ id: "sell-4" }),
    })

    expect(res.status).toBe(200)
    expect(mockFindMany).not.toHaveBeenCalled()
  })

  it("allows shrinking a SELL weight (improves the position)", async () => {
    setupMocks(SELL_4, [OTHER_BUY])

    const res = await PATCH(makeRequest("sell-4", { weightGram: 2 }), {
      params: Promise.resolve({ id: "sell-4" }),
    })

    expect(res.status).toBe(200)
  })

  it("allows turning a SELL into a BUY", async () => {
    setupMocks(SELL_4, [OTHER_BUY])

    const res = await PATCH(makeRequest("sell-4", { type: "BUY" }), {
      params: Promise.resolve({ id: "sell-4" }),
    })

    expect(res.status).toBe(200)
  })

  it("rejects growing a SELL beyond holdings", async () => {
    // Holds 10g (one BUY); editing the 4g SELL up to 12g would make the net
    // position -2g.
    setupMocks(SELL_4, [OTHER_BUY])

    const res = await PATCH(makeRequest("sell-4", { weightGram: 12 }), {
      params: Promise.resolve({ id: "sell-4" }),
    })
    const body = await res.json()

    expect(res.status).toBe(400)
    expect(body.error).toContain("Cannot sell more gold than you hold")
    expect(mockUpdate).not.toHaveBeenCalled()
  })

  it("rejects shrinking a BUY below the sold amount", async () => {
    // Current: BUY 10g, SELL 4g → net 6g. Shrinking the BUY to 3g would make
    // the net -1g.
    setupMocks(OTHER_BUY, [SELL_4])

    const res = await PATCH(makeRequest("buy-10", { weightGram: 3 }), {
      params: Promise.resolve({ id: "buy-10" }),
    })
    expect(res.status).toBe(400)
    expect(mockUpdate).not.toHaveBeenCalled()
  })
})
