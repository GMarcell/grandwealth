import { describe, it, expect, vi, beforeEach } from "vitest"

// ─── Hoisted mocks ───────────────────────────

const mockAuth = vi.hoisted(() => vi.fn())
const mockFindUser = vi.hoisted(() => vi.fn())
const mockUpdateUser = vi.hoisted(() => vi.fn())

vi.mock("@/lib/auth", () => ({ auth: mockAuth }))

vi.mock("@/lib/prisma", () => ({
  prisma: { user: { findUnique: mockFindUser, update: mockUpdateUser } },
}))

// Import after mocks
const { GET, PATCH } = await import("../route")

// ─── Helpers ─────────────────────────────────

function patch(body: unknown) {
  return PATCH(
    new Request("http://localhost/api/user/cash-settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  )
}

// ─── Tests ───────────────────────────────────

describe("GET /api/user/cash-settings", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockAuth.mockResolvedValue({ user: { id: "user-1" } })
  })

  it("returns 401 when unauthenticated", async () => {
    mockAuth.mockResolvedValue(null)
    const res = await GET()
    expect(res.status).toBe(401)
  })

  it("returns the stored opening balance", async () => {
    mockFindUser.mockResolvedValue({ openingCashBalance: 2_500_000 })

    const body = await (await GET()).json()
    expect(body).toEqual({ openingCashBalance: 2_500_000 })
  })

  it("falls back to 0 when the user row is missing", async () => {
    mockFindUser.mockResolvedValue(null)

    const body = await (await GET()).json()
    expect(body).toEqual({ openingCashBalance: 0 })
  })
})

describe("PATCH /api/user/cash-settings", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockAuth.mockResolvedValue({ user: { id: "user-1" } })
  })

  it("returns 401 when unauthenticated", async () => {
    mockAuth.mockResolvedValue(null)
    const res = await patch({ openingCashBalance: 1_000_000 })
    expect(res.status).toBe(401)
    expect(mockUpdateUser).not.toHaveBeenCalled()
  })

  it("stores the new opening balance", async () => {
    mockUpdateUser.mockResolvedValue({ openingCashBalance: 7_500_000 })

    const res = await patch({ openingCashBalance: 7_500_000 })
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(mockUpdateUser).toHaveBeenCalledWith({
      where: { id: "user-1" },
      data: { openingCashBalance: 7_500_000 },
      select: { openingCashBalance: true },
    })
    expect(body).toEqual({ openingCashBalance: 7_500_000 })
  })

  it("rejects negative, fractional, and absurd values", async () => {
    for (const value of [-1, 1500.5, 1_000_000_000_001, "5000", null]) {
      const res = await patch({ openingCashBalance: value })
      expect(res.status, `value ${String(value)}`).toBe(400)
    }
    expect(mockUpdateUser).not.toHaveBeenCalled()
  })

  it("requires the field to be present", async () => {
    const res = await patch({})
    expect(res.status).toBe(400)
  })
})
