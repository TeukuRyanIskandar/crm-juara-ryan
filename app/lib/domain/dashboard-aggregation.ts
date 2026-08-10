import { getMalaysiaToday, getMalaysiaYearMonth, isInMalaysiaMonth, type FirestoreDateInput } from './date'
import { toNumber } from './numeric'
import { visibleLeads, type OwnedLead, type VisibilityUser } from './visibility'

/** The subset of a `juara_leads` document the dashboard aggregation reads. */
export interface AggregationLead extends OwnedLead {
  status?: unknown
  createdAt?: unknown
  date?: unknown
  updatedAt?: unknown
  closedAt?: unknown
  value?: unknown
  pax?: unknown
}

const CLOSED_STATUS = 'Closed'

/** When a lead was created, matching the legacy app's `leadDate` (`public/index.html:1591`). */
function leadCreatedRaw(lead: AggregationLead): FirestoreDateInput {
  return (lead.createdAt || lead.date || lead.updatedAt) as FirestoreDateInput
}

/** When a lead was closed, matching the legacy app's `closedDate` (`public/index.html:1592`). */
function leadClosedRaw(lead: AggregationLead): FirestoreDateInput {
  return (lead.closedAt || lead.updatedAt || lead.date || lead.createdAt) as FirestoreDateInput
}

/** Matches the legacy app's `leadPax` (`public/index.html:1598`). */
function leadPaxCount(lead: AggregationLead): number {
  return parseInt(String(lead.pax), 10) || 1
}

/** One calendar month's rollup — matches the legacy app's `aggMonth` minus the spend/CPL/ROAS fields, which depend on campaign data a later ticket layers on top (see module doc). */
export interface MonthAggregate {
  month: number
  year: number
  leads: number
  closed: number
  pax: number
  sales: number
}

function monthKey(month: number, year: number): string {
  return `${year}-${month}`
}

/**
 * Leads created in, and leads closed in, a given Malaysia calendar month —
 * matching the legacy app's `aggMonth` (`public/index.html:1643-1649`), except
 * for the `spend`/`cpl`/`roas` fields: those also depend on campaign spend
 * data (`canonicalCampaigns`/campaign-history), which is a caller's concern to
 * layer on top rather than this module's — this module stays scoped to what
 * the leads collection alone determines.
 *
 * Applies role-based visibility itself (via `visibility.ts`) rather than
 * trusting the caller to pre-filter, matching the legacy app's `leadsMonth`/
 * `salesMonth`, which both compose `visLeads()` internally.
 *
 * For a rolling window of months, prefer `last12Months` — it buckets every
 * lead into its calendar month once, rather than re-scanning `leads` per month.
 */
export function aggregateMonth(leads: readonly AggregationLead[], month: number, year: number, user: VisibilityUser | null): MonthAggregate {
  const visible = visibleLeads(leads, user)
  const monthLeads = visible.filter((lead) => isInMalaysiaMonth(leadCreatedRaw(lead), month, year))
  const closedLeads = visible.filter(
    (lead) => lead.status === CLOSED_STATUS && isInMalaysiaMonth(leadClosedRaw(lead), month, year),
  )
  return {
    month,
    year,
    leads: monthLeads.length,
    closed: closedLeads.length,
    pax: closedLeads.reduce((sum, lead) => sum + leadPaxCount(lead), 0),
    sales: closedLeads.reduce((sum, lead) => sum + toNumber(lead.value), 0),
  }
}

/**
 * The trailing 12 calendar months (oldest first, current month last) —
 * matching the legacy app's `last12` (`public/index.html:1651-1659`). "Current
 * month" is read from the Malaysia calendar via `now`, replacing the legacy
 * app's `curMo()` UTC-offset convention (see `date.ts`'s module doc).
 *
 * Buckets every visible lead into its calendar month once (rather than
 * calling `aggregateMonth` per month, which would re-scan and re-parse dates
 * for all 12 months), then reads the 12 months of interest off those buckets.
 */
export function last12Months(leads: readonly AggregationLead[], user: VisibilityUser | null, now: Date = new Date()): MonthAggregate[] {
  const visible = visibleLeads(leads, user)

  const createdCounts = new Map<string, number>()
  const closedTotals = new Map<string, { closed: number; pax: number; sales: number }>()
  for (const lead of visible) {
    const created = getMalaysiaYearMonth(leadCreatedRaw(lead))
    if (created) {
      const key = monthKey(created.month, created.year)
      createdCounts.set(key, (createdCounts.get(key) ?? 0) + 1)
    }
    if (lead.status === CLOSED_STATUS) {
      const closed = getMalaysiaYearMonth(leadClosedRaw(lead))
      if (closed) {
        const key = monthKey(closed.month, closed.year)
        const totals = closedTotals.get(key) ?? { closed: 0, pax: 0, sales: 0 }
        totals.closed += 1
        totals.pax += leadPaxCount(lead)
        totals.sales += toNumber(lead.value)
        closedTotals.set(key, totals)
      }
    }
  }

  const [currentYear, currentMonth1based] = getMalaysiaToday(now).split('-').map(Number)
  const currentMonth = currentMonth1based - 1

  const out: MonthAggregate[] = []
  for (let i = 11; i >= 0; i--) {
    let month = currentMonth - i
    let year = currentYear
    while (month < 0) {
      month += 12
      year -= 1
    }
    const key = monthKey(month, year)
    const totals = closedTotals.get(key) ?? { closed: 0, pax: 0, sales: 0 }
    out.push({ month, year, leads: createdCounts.get(key) ?? 0, closed: totals.closed, pax: totals.pax, sales: totals.sales })
  }
  return out
}
