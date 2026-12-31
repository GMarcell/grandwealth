import { describe, it, expect, vi, beforeEach } from "vitest"

const mockAuth = vi.hoisted(() => vi.fn())
const mockEntryFind = vi.hoisted(() => vi.fn())
const mockEntryDelete = vi.hoisted(() => vi.fn())

vi.mock("@/lib/auth", () => ({ auth: mockAuth }))
vi.mock("@/lib/prisma", () => ({
  prisma: {
    walletEntry: { findUnique: mockEntryFind, delete: mockEntryDelete },
  },
}))

const { DELETE } = await import("../route")

const ADJUSTMENT = {
  id: "adj-1",
  walletId: "w1",
  kind: "RECONCILIATION",
  wallet: { id: "w1", userId: "user-1", archived: false },
}

function callDelete(pathWalletId = "w1", entryId = "adj-1", userId = "user-1") {
  mockAuth.mockResolvedValue({ user: { id: userId } })
  return DELETE(
    new Request(`http://localhost/api/wallets/${pathWalletId}/adjustments/${entryId}`, {
      method: "DELETE",
    }),
    { params: Promise.resolve({ id: pathWalletId, entryId }) },
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  mockEntryFind.mockResolvedValue(ADJUSTMENT)
  mockEntryDelete.mockResolvedValue(ADJUSTMENT)
})

describe("DELETE /api/wallets/[id]/adjustments/[entryId]", () => {
  it("deletes a reconciliation adjustment on an active wallet", async () => {
    const res = await callDelete()

    expect(res.status).toBe(200)
    expect(mockEntryDelete).toHaveBeenCalledWith({ where: { id: "adj-1" } })
  })

  it("refuses to delete an adjustment on an archived wallet", async () => {
    mockEntryFind.mockResolvedValue({
      ...ADJUSTMENT,
      wallet: { id: "w1", userId: "user-1", archived: true },
    })
    const res = await callDelete()

    expect(res.status).toBe(400)
    expect(mockEntryDelete).not.toHaveBeenCalled()
  })

  it("refuses to delete migrated savings records", async () => {
    mockEntryFind.mockResolvedValue({ ...ADJUSTMENT, kind: "MIGRATED_SAVINGS" })
    const res = await callDelete()

    expect(res.status).toBe(400)
    expect(mockEntryDelete).not.toHaveBeenCalled()
  })

  it("returns 404 for another user's adjustment", async () => {
    const res = await callDelete("w1", "adj-1", "user-2")

    expect(res.status).toBe(404)
    expect(mockEntryDelete).not.toHaveBeenCalled()
  })

  it("returns 404 when the entry belongs to a different wallet", async () => {
    const res = await callDelete("w2", "adj-1")

    expect(res.status).toBe(404)
    expect(mockEntryDelete).not.toHaveBeenCalled()
  })
})
