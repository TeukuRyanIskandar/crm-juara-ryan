// Single Malaysia-time convention for the whole app. Every calendar-day computation
// (month filters, "today", stale-lead day counts, date-range presets) must go through
// this module rather than reading Date#getMonth()/getFullYear() directly — those read
// the *host machine's* local timezone, which is not necessarily Asia/Kuala_Lumpur and
// is the root cause of the month-boundary bugs this module replaces.

const MALAYSIA_TIME_ZONE = 'Asia/Kuala_Lumpur'

const MALAYSIA_DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: MALAYSIA_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/

/** Every shape a date value is stored as in Firestore across `juara_leads` and related collections. */
export type FirestoreDateInput =
  | Date
  | string
  | number
  | { seconds: number }
  | { toDate: () => Date }
  | null
  | undefined

/** A calendar day in Malaysia's civil calendar, formatted "YYYY-MM-DD". Carries no time-of-day or offset. */
export type MalaysiaDateString = string

function isFirestoreTimestampLike(raw: object): raw is { toDate: () => Date } {
  return typeof (raw as { toDate?: unknown }).toDate === 'function'
}

function hasSecondsField(raw: object): raw is { seconds: number } {
  return typeof (raw as { seconds?: unknown }).seconds === 'number'
}

/**
 * Resolves any Firestore-stored date shape to a real JS instant.
 * Returns null for missing/unparseable input rather than an Invalid Date.
 */
export function toInstant(raw: FirestoreDateInput): Date | null {
  if (raw == null) return null
  if (raw instanceof Date) return isNaN(raw.getTime()) ? null : raw
  if (typeof raw === 'object') {
    if (isFirestoreTimestampLike(raw)) {
      const d = raw.toDate()
      return isNaN(d.getTime()) ? null : d
    }
    if (hasSecondsField(raw)) {
      const d = new Date(raw.seconds * 1000)
      return isNaN(d.getTime()) ? null : d
    }
    return null
  }
  const d = new Date(raw)
  return isNaN(d.getTime()) ? null : d
}

/**
 * Resolves any Firestore-stored date shape to its Malaysia calendar day.
 * `YYYY-MM-DD` strings carry no time-of-day, so they're already a Malaysia calendar
 * day by construction and are returned as-is rather than run through timezone conversion.
 * Everything else (Timestamp, `{seconds}`, native Date, full ISO string) is an instant,
 * which is converted by reading its calendar fields in Asia/Kuala_Lumpur — this is what
 * makes the result independent of the host machine's local timezone.
 */
export function toMalaysiaDateString(raw: FirestoreDateInput): MalaysiaDateString | null {
  if (typeof raw === 'string' && DATE_ONLY_PATTERN.test(raw)) return raw
  const instant = toInstant(raw)
  return instant ? MALAYSIA_DATE_FORMATTER.format(instant) : null
}

/** Today's Malaysia calendar day. Pass `now` in tests to avoid depending on the system clock. */
export function getMalaysiaToday(now: Date = new Date()): MalaysiaDateString {
  return MALAYSIA_DATE_FORMATTER.format(now)
}

/** Shifts a Malaysia calendar day by `days` (negative to go back) and returns the resulting calendar day. */
export function addDaysToMalaysiaDateString(dateString: MalaysiaDateString, days: number): MalaysiaDateString {
  const [year, month, day] = dateString.split('-').map(Number)
  // Anchored at UTC noon so a +/- day shift can never cross into a different
  // Malaysia calendar day than the arithmetic intends, regardless of host timezone.
  const anchor = new Date(Date.UTC(year, month - 1, day, 12))
  anchor.setUTCDate(anchor.getUTCDate() + days)
  return MALAYSIA_DATE_FORMATTER.format(anchor)
}

/** The `{ year, month }` (month is 0-indexed, matching `Date#getMonth()`) of a date's Malaysia calendar day. */
export function getMalaysiaYearMonth(raw: FirestoreDateInput): { year: number; month: number } | null {
  const dateString = toMalaysiaDateString(raw)
  if (!dateString) return null
  const [year, month] = dateString.split('-').map(Number)
  return { year, month: month - 1 }
}

/** Whether a date falls in the given Malaysia calendar month (0-indexed) and year. */
export function isInMalaysiaMonth(raw: FirestoreDateInput, month: number, year: number): boolean {
  const yearMonth = getMalaysiaYearMonth(raw)
  return yearMonth !== null && yearMonth.month === month && yearMonth.year === year
}

/** Malaysia has never observed DST, so its UTC offset is a fixed +8 hours year-round. */
const MALAYSIA_UTC_OFFSET_MS = 8 * 60 * 60 * 1000

/**
 * The real instants (as UTC `Date`s) at which a Malaysia calendar day begins
 * (00:00:00.000 MYT) and ends (23:59:59.999 MYT). Used by dashboard date-range
 * filtering to test whether a lead's instant falls within a selected range of
 * Malaysia calendar days — pure arithmetic on the fixed +8h offset, so (like
 * the rest of this module) the result never depends on the host machine's
 * local timezone.
 */
export function malaysiaDayBounds(dateString: MalaysiaDateString): { start: Date; end: Date } {
  const [year, month, day] = dateString.split('-').map(Number)
  const start = new Date(Date.UTC(year, month - 1, day) - MALAYSIA_UTC_OFFSET_MS)
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000 - 1)
  return { start, end }
}
