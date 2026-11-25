import { describe, it, expect } from "vitest"
import { advanceRecurringDate, skipNextOccurrence } from "../recurring"

describe("advanceRecurringDate", () => {
  it("advances weekly by 7 days", () => {
    const next = advanceRecurringDate(new Date(2026, 0, 5), "WEEKLY")
    expect(next.toISOString()).toBe(new Date(2026, 0, 12).toISOString())
  })

  it("advances monthly by one month", () => {
    const next = advanceRecurringDate(new Date(2026, 0, 15), "MONTHLY")
    expect(next.toISOString()).toBe(new Date(2026, 1, 15).toISOString())
  })

  it("advances yearly by one year", () => {
    const next = advanceRecurringDate(new Date(2026, 2, 10), "YEARLY")
    expect(next.toISOString()).toBe(new Date(2027, 2, 10).toISOString())
  })

  it("handles month-end overflow for monthly frequency (Jan 31 → Mar 2 in non-leap years is avoided by date-fns semantics; JS Date overflows)", () => {
    // JS Date.setMonth overflows: Jan 31 + 1 month = Mar 3 (Feb 31 doesn't exist).
    const next = advanceRecurringDate(new Date(2026, 0, 31), "MONTHLY")
    expect(next.getMonth()).toBe(2) // March
  })
})

describe("skipNextOccurrence", () => {
  it("advances past the pending occurrence without changing the date it skipped", () => {
    const nextDate = new Date(2026, 0, 15)
    const result = skipNextOccurrence({
      nextDate,
      frequency: "MONTHLY",
      endDate: null,
    })

    expect(result.skippedDate.toISOString()).toBe(nextDate.toISOString())
    expect(result.nextDate.toISOString()).toBe(
      new Date(2026, 1, 15).toISOString()
    )
    expect(result.finished).toBe(false)
  })

  it("does not mutate the schedule's current nextDate", () => {
    const nextDate = new Date(2026, 0, 15)
    skipNextOccurrence({ nextDate, frequency: "WEEKLY", endDate: null })
    expect(nextDate.toISOString()).toBe(new Date(2026, 0, 15).toISOString())
  })

  it("marks the schedule finished when the new occurrence passes the end date", () => {
    const result = skipNextOccurrence({
      nextDate: new Date(2026, 0, 15),
      frequency: "MONTHLY",
      endDate: new Date(2026, 1, 1),
    })

    expect(result.finished).toBe(true)
    expect(result.nextDate.toISOString()).toBe(
      new Date(2026, 1, 15).toISOString()
    )
  })

  it("keeps the schedule active when the new occurrence lands on the end date", () => {
    const result = skipNextOccurrence({
      nextDate: new Date(2026, 0, 15),
      frequency: "MONTHLY",
      endDate: new Date(2026, 1, 15),
    })

    expect(result.finished).toBe(false)
  })
})
