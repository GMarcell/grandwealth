/**
 * Date helpers for calendar dates in Jakarta (WIB, UTC+7, no daylight saving).
 * Date keys use YYYY-MM-DD.
 */

export const JAKARTA_TIME_ZONE = "Asia/Jakarta"

const DAY_MS = 24 * 60 * 60 * 1000
const DATE_KEY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

export interface JakartaDateRange {
  /** First instant of the date in WIB. */
  start: Date
  /** First instant of the next date in WIB. */
  endExclusive: Date
  /** Last instant of the date in WIB, for inclusive cutoffs. */
  cutoff: Date
}

/** Today's calendar date in Jakarta, as YYYY-MM-DD. */
export function getJakartaDateKey(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: JAKARTA_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now)

  const value = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? ""

  return `${value("year")}-${value("month")}-${value("day")}`
}

/** Return the WIB range for a real calendar date, or null when it is invalid. */
export function parseJakartaDateKey(value: string): JakartaDateRange | null {
  const match = DATE_KEY_PATTERN.exec(value)
  if (!match) return null

  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])

  const calendar = new Date(0)
  calendar.setUTCFullYear(year, month - 1, day)
  calendar.setUTCHours(0, 0, 0, 0)
  if (
    calendar.getUTCFullYear() !== year ||
    calendar.getUTCMonth() !== month - 1 ||
    calendar.getUTCDate() !== day
  ) {
    return null
  }

  const start = new Date(`${value}T00:00:00.000+07:00`)
  if (Number.isNaN(start.getTime())) return null

  const endExclusive = new Date(start.getTime() + DAY_MS)
  return { start, endExclusive, cutoff: new Date(endExclusive.getTime() - 1) }
}

/** A WIB calendar date is in the future after today's date in Jakarta. */
export function isFutureJakartaDate(value: string, now: Date = new Date()): boolean {
  return value > getJakartaDateKey(now)
}

/**
 * Store a WIB calendar date at 12:00 WIB. Noon keeps the same date in WIB and
 * UTC, away from both day boundaries.
 */
export function jakartaDateKeyToStoredDate(value: string): Date {
  const range = parseJakartaDateKey(value)
  if (!range) throw new Error("Invalid Jakarta date")
  return new Date(range.start.getTime() + 12 * 60 * 60 * 1000)
}

/** True when value is a real WIB date that is not in the future. */
export function isJakartaDateKey(value: string, now: Date = new Date()): boolean {
  return parseJakartaDateKey(value) !== null && !isFutureJakartaDate(value, now)
}
