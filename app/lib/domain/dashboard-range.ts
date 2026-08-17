// Date-range presets and period-over-period comparison for the live dashboard —
// ported from the legacy app's `dashRange`/`previousDashRange`/`dashRangeLabel`
// (`public/index.html:1792-1827`, `1785-1791`), the *shipped* dashboard's range
// logic (see `dashboard-metrics.ts`'s module doc for why this, not the dead v12
// redesign's copy of the same functions at `public/index.html:4041-4042`).
//
// Every boundary is a Malaysia calendar-day string (`YYYY-MM-DD`, from
// `date.ts`), not a host-timezone `Date` — replacing legacy's `myToday()`/
// `dayStart`/`dayEnd`, which read local `Date` getters off an already
// UTC+8-shifted instant and so only produced correct Malaysia calendar days on
// a host machine also running in that timezone.

import { addDaysToMalaysiaDateString, getMalaysiaToday, malaysiaDayBounds, type MalaysiaDateString } from './date'

/** The eight range choices the live dashboard's preset selector offers, in display order — matches legacy `v6Presets` (`public/index.html:1882-1886`). */
export type DashboardPreset = 'today' | 'yesterday' | 'last3' | 'last7' | 'last30' | 'month' | 'prevmonth' | 'custom'

export const DASHBOARD_PRESETS: ReadonlyArray<readonly [DashboardPreset, string]> = [
  ['today', 'Hari Ini'],
  ['yesterday', 'Semalam'],
  ['last3', '3 Hari Lepas'],
  ['last7', '7 Hari Lepas'],
  ['last30', '30 Hari'],
  ['month', 'Bulan Ini'],
  ['prevmonth', 'Bulan Lepas'],
  ['custom', 'Pilih Tarikh'],
]

export function isDashboardPreset(value: unknown): value is DashboardPreset {
  return typeof value === 'string' && DASHBOARD_PRESETS.some(([preset]) => preset === value)
}

const MONTH_ABBR = ['Jan', 'Feb', 'Mac', 'Apr', 'Mei', 'Jun', 'Jul', 'Ogos', 'Sep', 'Okt', 'Nov', 'Dis']
const MONTH_FULL = [
  'Januari',
  'Februari',
  'Mac',
  'April',
  'Mei',
  'Jun',
  'Julai',
  'Ogos',
  'September',
  'Oktober',
  'November',
  'Disember',
]

/** A resolved range: a comparable pair of Malaysia calendar-day boundaries, plus its display label. */
export interface DashboardRange {
  /** `'compare'` only ever comes from `previousDashboardRange` — never a user-selectable preset. */
  preset: DashboardPreset | 'compare'
  start: MalaysiaDateString
  end: MalaysiaDateString
  label: string
  days: number
}

export interface DashboardRangeInput {
  preset: DashboardPreset
  start?: string
  end?: string
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

function ymdParts(dateString: MalaysiaDateString): [number, number, number] {
  const [year, month, day] = dateString.split('-').map(Number)
  return [year, month, day]
}

/** Days in a given month (`month1` is 1-indexed). Pure calendar arithmetic via `Date.UTC`, so it never depends on the host's local timezone. */
function daysInMonth(year: number, month1: number): number {
  return new Date(Date.UTC(year, month1, 0)).getUTCDate()
}

function firstOfMonth(year: number, month1: number): string {
  return `${year}-${pad2(month1)}-01`
}

function lastOfMonth(year: number, month1: number): string {
  return `${year}-${pad2(month1)}-${pad2(daysInMonth(year, month1))}`
}

/** Shifts `(year, month1)` by `delta` whole months, wrapping the year. */
function shiftMonth(year: number, month1: number, delta: number): [number, number] {
  let index = month1 - 1 + delta
  let y = year
  while (index < 0) {
    index += 12
    y -= 1
  }
  while (index > 11) {
    index -= 12
    y += 1
  }
  return [y, index + 1]
}

/** Matches legacy `daysInclusive` (`public/index.html:1780`): inclusive day count between two calendar days, at least 1. */
export function daysInclusive(start: MalaysiaDateString, end: MalaysiaDateString): number {
  const [sy, sm, sd] = ymdParts(start)
  const [ey, em, ed] = ymdParts(end)
  const a = Date.UTC(sy, sm - 1, sd)
  const b = Date.UTC(ey, em - 1, ed)
  return Math.max(1, Math.round((b - a) / 86400000) + 1)
}

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/

function isValidDateString(value: unknown): value is string {
  return typeof value === 'string' && DATE_ONLY_PATTERN.test(value)
}

/** Matches legacy `dashRangeLabel` (`public/index.html:1785-1791`). */
export function dashboardRangeLabel(start: MalaysiaDateString, end: MalaysiaDateString): string {
  const [sy, sm, sd] = ymdParts(start)
  const [ey, em, ed] = ymdParts(end)
  if (start === end) return `${sd} ${MONTH_FULL[sm - 1]} ${sy}`
  if (sy === ey && sm === em) return `${sd}–${ed} ${MONTH_FULL[em - 1]} ${ey}`
  if (sy === ey) return `${sd} ${MONTH_ABBR[sm - 1]}–${ed} ${MONTH_ABBR[em - 1]} ${ey}`
  return `${sd} ${MONTH_ABBR[sm - 1]} ${sy}–${ed} ${MONTH_ABBR[em - 1]} ${ey}`
}

/**
 * Resolves a preset (plus, for `'custom'`, a start/end pair) to a concrete
 * range — matches legacy `dashRange` (`public/index.html:1792-1813`). An
 * unrecognized preset falls back to `'month'`, same as legacy. A reversed
 * custom start/end pair is swapped rather than rejected, also matching legacy.
 */
export function resolveDashboardRange(input: DashboardRangeInput, now: Date = new Date()): DashboardRange {
  const today = getMalaysiaToday(now)
  const [todayYear, todayMonth] = ymdParts(today)

  let preset: DashboardPreset = input.preset
  let start: MalaysiaDateString = today
  let end: MalaysiaDateString = today

  if (preset === 'today') {
    // start/end already default to today.
  } else if (preset === 'yesterday') {
    start = addDaysToMalaysiaDateString(today, -1)
    end = start
  } else if (preset === 'last3') {
    start = addDaysToMalaysiaDateString(today, -2)
  } else if (preset === 'last7') {
    start = addDaysToMalaysiaDateString(today, -6)
  } else if (preset === 'last30') {
    start = addDaysToMalaysiaDateString(today, -29)
  } else if (preset === 'month') {
    start = firstOfMonth(todayYear, todayMonth)
  } else if (preset === 'prevmonth') {
    const [prevYear, prevMonth] = shiftMonth(todayYear, todayMonth, -1)
    start = firstOfMonth(prevYear, prevMonth)
    end = lastOfMonth(prevYear, prevMonth)
  } else if (preset === 'custom') {
    start = isValidDateString(input.start) ? input.start : firstOfMonth(todayYear, todayMonth)
    end = isValidDateString(input.end) ? input.end : today
    if (start > end) [start, end] = [end, start]
  } else {
    preset = 'month'
    start = firstOfMonth(todayYear, todayMonth)
  }

  return { preset, start, end, label: dashboardRangeLabel(start, end), days: daysInclusive(start, end) }
}

/**
 * The immediately-preceding range of the same length, for period-over-period
 * comparison — matches legacy `previousDashRange` (`public/index.html:1814-1827`).
 * A `'month'` range (current month to date) compares against the *same
 * day-of-month* window in the previous month (clamped to that month's actual
 * length), not the full previous month — so a partial current month is
 * compared like-for-like rather than against a longer prior period.
 */
export function previousDashboardRange(range: DashboardRange): DashboardRange {
  let start: MalaysiaDateString
  let end: MalaysiaDateString

  if (range.preset === 'month') {
    const [year, month] = ymdParts(range.start)
    const [prevYear, prevMonth] = shiftMonth(year, month, -1)
    start = firstOfMonth(prevYear, prevMonth)
    const clampedDay = Math.min(range.days, daysInMonth(prevYear, prevMonth))
    end = `${prevYear}-${pad2(prevMonth)}-${pad2(clampedDay)}`
  } else if (range.preset === 'prevmonth') {
    const [year, month] = ymdParts(range.start)
    const [prevYear, prevMonth] = shiftMonth(year, month, -1)
    start = firstOfMonth(prevYear, prevMonth)
    end = lastOfMonth(prevYear, prevMonth)
  } else {
    end = addDaysToMalaysiaDateString(range.start, -1)
    start = addDaysToMalaysiaDateString(end, -(range.days - 1))
  }

  return { preset: 'compare', start, end, label: dashboardRangeLabel(start, end), days: daysInclusive(start, end) }
}

/** Whether `range` is exactly "the current Malaysia calendar month, up to and including today" — matches the fallback-eligibility check inside legacy `spendDashRange` (`public/index.html:1844-1845`). */
export function isCurrentMonthToDate(range: DashboardRange, today: MalaysiaDateString): boolean {
  const [year, month] = ymdParts(today)
  return range.start === firstOfMonth(year, month) && range.end === today
}

/** Whether an instant falls within a resolved range's Malaysia calendar days, inclusive of both endpoints — matches legacy `dateInDashRange` (`public/index.html:1781-1784`). */
export function instantWithinDashboardRange(instant: Date | null, range: DashboardRange): boolean {
  if (!instant) return false
  const { start } = malaysiaDayBounds(range.start)
  const { end } = malaysiaDayBounds(range.end)
  return instant.getTime() >= start.getTime() && instant.getTime() <= end.getTime()
}

/**
 * Splits a resolved range into trend-chart buckets — ported from the legacy
 * app's `dashTrendBuckets` (`public/index.html:1866-1881`). A range of 31 days
 * or fewer becomes one bucket per calendar day ("Harian"); a longer range
 * becomes one bucket per calendar month ("Bulanan"), with the first/last
 * bucket clamped to the range's own start/end. Each bucket is itself a
 * `DashboardRange`, so the same `leadsInDashboardRange`/
 * `closedLeadsInDashboardRange` filters can count it directly.
 */
export function dashboardTrendBuckets(range: DashboardRange): { mode: 'Harian' | 'Bulanan'; points: DashboardRange[] } {
  if (range.days <= 31) {
    const points: DashboardRange[] = []
    let day = range.start
    while (day <= range.end) {
      const [, month, date] = ymdParts(day)
      points.push({ preset: 'compare', start: day, end: day, label: `${date} ${MONTH_ABBR[month - 1]}`, days: 1 })
      day = addDaysToMalaysiaDateString(day, 1)
    }
    return { mode: 'Harian', points }
  }

  const [startYear, startMonth] = ymdParts(range.start)
  let [year, month] = [startYear, startMonth]
  const points: DashboardRange[] = []
  for (;;) {
    const monthStart = firstOfMonth(year, month)
    if (monthStart > range.end) break
    const monthEnd = lastOfMonth(year, month)
    const bucketStart = monthStart < range.start ? range.start : monthStart
    const bucketEnd = monthEnd > range.end ? range.end : monthEnd
    points.push({
      preset: 'compare',
      start: bucketStart,
      end: bucketEnd,
      label: `${MONTH_ABBR[month - 1]} ${String(year).slice(-2)}`,
      days: daysInclusive(bucketStart, bucketEnd),
    })
    ;[year, month] = shiftMonth(year, month, 1)
  }
  return { mode: 'Bulanan', points }
}
