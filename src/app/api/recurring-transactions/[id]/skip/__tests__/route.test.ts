import { describe, it, expect, vi, beforeEach } from "vitest"

// ─── Hoisted mocks (available before module instantiation) ───

const mockAuth = vi.hoisted(() => vi.fn())
const mockFindUnique = vi.hoisted(() => vi.fn())
const mockUpdate = vi.hoisted(() => vi.fn())
const mockFindUser = vi.hoisted(() => vi.fn())
const mockRateLimit = vi.hoisted(() => vi.fn())

vi.mock("@/lib/auth", () => ({ auth: mockAuth }))

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: mockFindUser },
    recurringTransaction: {
      findUnique: mockFindUnique,
      update: mockUpdate,
    },
  },
}))

vi.mock("@/lib/rate-limit", () => ({
  rateLimit: mockRateLimit,
  getRateLimitKey: vi.fn(() => "ip"),
}))

/** Entitled user shape returned by the Pro guard's user lookup. */
const PRO_USER = {
  role: "USER",
  plan: "PRO",
  subscriptionStatus: "ACTIVE",
  currentPeriodEnd: null,
  suspended: false,
}

const { POST } = await import("../route")

// ─── Fixtures ─────────────────────────────────

const SCHEDULE = {
  id: "recurring-1",
  userId: "user-1",
  type: "EXPENSE",
  category: "HOUSING",
  amount: 5_000_000,
  description: "Monthly rent",
  frequency: "MONTHLY",
  startDate: new Date(2025, 11, 15),
  endDate: null,
  nextDate: new Date(2026, 0, 15),
  active: true,
  savingsGoalId: null,
}

function makeRequest(id: string): Request {
  return new Request(`http://localhost/api/recurring-transactions/${id}/skip`, {
    method: "POST",
  })
}

function callSkip(id = "recurring-1") {
  return POST(makeRequest(id), { params: Promise.resolve({ id }) })
}

function allowRateLimit() {
  mockRateLimit.mockResolvedValue({ allowed: true, resetTime: Date.now() + 60_000 })
}

// ─── Tests ───────────────────────────────────

describe("POST /api/recurring-transactions/[id]/skip — auth & ownership", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    allowRateLimit()
  })

  it("returns 401 when the user is not authenticated", async () => {
    mockAuth.mockResolvedValue(null)

    const res = await callSkip()
    expect(res.status).toBe(401)
    expect(mockUpdate).not.toHaveBeenCalled()
  })

  it("returns 403 when the user is on the Free plan", async () => {
    mockAuth.mockResolvedValue({ user: { id: "user-1" } })
    mockFindUser.mockResolvedValue({
      role: "USER",
      plan: "FREE",
      subscriptionStatus: null,
      currentPeriodEnd: null,
      suspended: false,
    })

    const res = await callSkip()
    expect(res.status).toBe(403)
    expect(mockUpdate).not.toHaveBeenCalled()
  })

  it("returns 404 when the schedule belongs to someone else", async () => {
    mockAuth.mockResolvedValue({ user: { id: "user-1" } })
    mockFindUser.mockResolvedValue(PRO_USER)
    mockFindUnique.mockResolvedValue({ ...SCHEDULE, userId: "user-2" })

    const res = await callSkip()
    expect(res.status).toBe(404)
    expect(mockUpdate).not.toHaveBeenCalled()
  })

  it("returns 429 when rate limited", async () => {
    mockRateLimit.mockResolvedValue({
      allowed: false,
      resetTime: Date.now() + 30_000,
    })

    const res = await callSkip()
    expect(res.status).toBe(429)
  })
})

describe("POST /api/recurring-transactions/[id]/skip — advancing", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    allowRateLimit()
    mockAuth.mockResolvedValue({ user: { id: "user-1" } })
    mockFindUser.mockResolvedValue(PRO_USER)
  })

  it("refuses to skip a paused schedule", async () => {
    mockFindUnique.mockResolvedValue({ ...SCHEDULE, active: false })

    const res = await callSkip()
    expect(res.status).toBe(400)
    expect(mockUpdate).not.toHaveBeenCalled()
  })

  it("advances the next date and stays active for an open-ended schedule", async () => {
    mockFindUnique.mockResolvedValue(SCHEDULE)
    mockUpdate.mockImplementation(
      async (args: { data: Record<string, unknown> }) => ({
        ...SCHEDULE,
        ...args.data,
        savingsGoal: null,
      })
    )

    const res = await callSkip()
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body.nextDate).toBe(new Date(2026, 1, 15).toISOString())
    expect(body.skippedDate).toBe(new Date(2026, 0, 15).toISOString())
    expect(body.active).toBe(true)
    expect(body.finished).toBe(false)
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { nextDate: new Date(2026, 1, 15), active: true },
      })
    )
  })

  it("deactivates the schedule once the next occurrence passes its end date", async () => {
    mockFindUnique.mockResolvedValue({
      ...SCHEDULE,
      endDate: new Date(2026, 1, 1),
    })
    mockUpdate.mockImplementation(
      async (args: { data: Record<string, unknown> }) => ({
        ...SCHEDULE,
        ...args.data,
        savingsGoal: null,
      })
    )

    const res = await callSkip()
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body.finished).toBe(true)
    expect(body.active).toBe(false)
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { nextDate: new Date(2026, 1, 15), active: false },
      })
    )
  })
})
