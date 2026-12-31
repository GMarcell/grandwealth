import { describe, expect, it } from "vitest"
import {
  getJakartaDateKey,
  isFutureJakartaDate,
  jakartaDateKeyToStoredDate,
  parseJakartaDateKey,
} from "../jakarta-date"

describe("Jakarta date keys", () => {
  it("uses the WIB calendar day at the UTC day boundary", () => {
    expect(getJakartaDateKey(new Date("2026-12-31T16:59:59.999Z"))).toBe("2026-12-31")
    expect(getJakartaDateKey(new Date("2026-12-31T17:00:00.000Z"))).toBe("2027-01-01")
  })

  it("returns the inclusive WIB day range", () => {
    const range = parseJakartaDateKey("2026-12-30")
    expect(range).not.toBeNull()
    expect(range?.start.toISOString()).toBe("2026-12-29T17:00:00.000Z")
    expect(range?.endExclusive.toISOString()).toBe("2026-12-30T17:00:00.000Z")
    expect(range?.cutoff.toISOString()).toBe("2026-12-30T16:59:59.999Z")
  })

  it("stores a date at noon WIB", () => {
    expect(jakartaDateKeyToStoredDate("2026-12-30").toISOString()).toBe(
      "2026-12-30T05:00:00.000Z",
    )
  })

  it("rejects malformed and impossible dates", () => {
    expect(parseJakartaDateKey("2026-2-3")).toBeNull()
    expect(parseJakartaDateKey("2026-02-30")).toBeNull()
    expect(parseJakartaDateKey("not-a-date")).toBeNull()
  })

  it("detects future dates in Jakarta, not UTC", () => {
    const now = new Date("2026-12-31T16:30:00.000Z") // 23:30 WIB, Dec 31
    expect(isFutureJakartaDate("2026-12-31", now)).toBe(false)
    expect(isFutureJakartaDate("2027-01-01", now)).toBe(true)

    const afterMidnightWib = new Date("2026-12-31T17:05:00.000Z") // 00:05 WIB, Jan 1
    expect(isFutureJakartaDate("2027-01-01", afterMidnightWib)).toBe(false)
    expect(isFutureJakartaDate("2027-01-02", afterMidnightWib)).toBe(true)
  })
})
