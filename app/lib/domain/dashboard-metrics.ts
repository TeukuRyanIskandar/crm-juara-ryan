// Leads/closed/sales/pax totals, zone rollup, and the mini-leaderboard for a
// dashboard range — ported from the legacy app's `leadsDashRange`/
// `salesDashRange`/`aggDashRange`/`agentDashStat` and the zone-rollup inline
// logic inside `renderDash` (`public/index.html:1839-1861`, `1985-1990`).
//
// This is the *shipped* dashboard's range-based aggregation, deliberately
// separate from ticket 07's `dashboard-aggregation.ts` (`aggregateMonth`/
// `last12Months`), which is calendar-month-based and serves the monthly
// report screens (tickets 16/17) instead — the live dashboard has never used
// month-based aggregation; it uses the arbitrary date-range presets this
// module supports.

import { toInstant, type FirestoreDateInput } from './date'
import { instantWithinDashboardRange, type DashboardRange } from './dashboard-range'
import { costPerLead, returnOnAdSpend, spendForDashboardRange, type CampaignSpendLike, type SpendHistoryLike, type SpendInfo } from './dashboard-spend'
import { ZONES_BY_STATE, zoneForState } from './geography'
import { toNumber } from './numeric'
import { visibleLeads, type OwnedLead, type VisibilityUser } from './visibility'

/** The subset of a `juara_leads` document the dashboard reads. */
export interface DashboardLead extends OwnedLead {
  status?: unknown
  createdAt?: unknown
  date?: unknown
  updatedAt?: unknown
  closedAt?: unknown
  value?: unknown
  pax?: unknown
  negeri?: unknown
}

const CLOSED_STATUS = 'Closed'

/** Matches legacy `leadDate` (`public/index.html:1591`). */
function leadCreatedRaw(lead: DashboardLead): FirestoreDateInput {
  return (lead.createdAt || lead.date || lead.updatedAt) as FirestoreDateInput
}

/** Matches legacy `closedDate` (`public/index.html:1592`). */
function leadClosedRaw(lead: DashboardLead): FirestoreDateInput {
  return (lead.closedAt || lead.updatedAt || lead.date || lead.createdAt) as FirestoreDateInput
}

/** Matches legacy `leadPax` (`public/index.html:1598`). */
function leadPaxCount(lead: DashboardLead): number {
  return parseInt(String(lead.pax), 10) || 1
}

/** Visible leads created within the range — matches legacy `leadsDashRange` (`public/index.html:1839`). */
export function leadsInDashboardRange<T extends DashboardLead>(
  leads: readonly T[],
  user: VisibilityUser | null,
  range: DashboardRange,
): T[] {
  return visibleLeads(leads, user).filter((lead) => instantWithinDashboardRange(toInstant(leadCreatedRaw(lead)), range))
}

/** Visible `Closed` leads closed within the range — matches legacy `salesDashRange` (`public/index.html:1840`). */
export function closedLeadsInDashboardRange<T extends DashboardLead>(
  leads: readonly T[],
  user: VisibilityUser | null,
  range: DashboardRange,
): T[] {
  return visibleLeads(leads, user).filter(
    (lead) => lead.status === CLOSED_STATUS && instantWithinDashboardRange(toInstant(leadClosedRaw(lead)), range),
  )
}

export interface DashboardAggregate {
  range: DashboardRange
  leads: number
  closed: number
  pax: number
  sales: number
  spend: number
  spendInfo: SpendInfo
  cpl: number | null
  roas: number | null
}

/**
 * One range's full KPI set — matches legacy `aggDashRange` (`public/index.html:1852-1857`).
 * `history`/`currentMonthCampaigns` are `juara_campaign_history` rows and
 * (already de-duplicated) `juara_campaigns` records respectively; `today` is
 * this range's Malaysia "today" string, needed by the current-month-to-date
 * spend fallback (see `dashboard-spend.ts`).
 */
export function aggregateDashboardRange(
  leads: readonly DashboardLead[],
  user: VisibilityUser | null,
  range: DashboardRange,
  history: readonly SpendHistoryLike[],
  currentMonthCampaigns: readonly CampaignSpendLike[],
  today: string,
): DashboardAggregate {
  const createdLeads = leadsInDashboardRange(leads, user, range)
  const closedLeads = closedLeadsInDashboardRange(leads, user, range)
  const sales = closedLeads.reduce((sum, lead) => sum + toNumber(lead.value), 0)
  const pax = closedLeads.reduce((sum, lead) => sum + leadPaxCount(lead), 0)
  const spendInfo = spendForDashboardRange(history, currentMonthCampaigns, range, today)

  return {
    range,
    leads: createdLeads.length,
    closed: closedLeads.length,
    pax,
    sales,
    spend: spendInfo.value,
    spendInfo,
    cpl: costPerLead(spendInfo, createdLeads.length),
    roas: returnOnAdSpend(spendInfo, sales),
  }
}

/** Matches legacy's inline growth-percentage math for the leads/closed KPI cards (`public/index.html:1907-1908`): 0, not a divide-by-zero `NaN`/`Infinity`, when there's no prior-period baseline. */
export function percentGrowth(current: number, previous: number): number {
  return previous > 0 ? Math.round(((current - previous) / previous) * 100) : 0
}

export interface ZoneRollupEntry {
  zone: string
  value: number
}

export interface ZoneRollup {
  entries: ZoneRollupEntry[]
  total: number
}

/**
 * Closed-lead sales value grouped by zone, descending — matches legacy's
 * inline zone rollup inside `renderDash` (`public/index.html:1985-1989`). Every
 * zone from `ZONES_BY_STATE` appears even at zero, except `'Lain'` (the
 * catch-all for unrecognized states), which is only shown once it has a
 * nonzero total — same as legacy.
 */
export function zoneRollup(leads: readonly DashboardLead[], user: VisibilityUser | null, range: DashboardRange): ZoneRollup {
  const closedLeads = closedLeadsInDashboardRange(leads, user, range)
  const totals = new Map<string, number>(ZONES_BY_STATE.map(([zone]) => [zone, 0]))
  for (const lead of closedLeads) {
    const zone = zoneForState(String(lead.negeri ?? ''))
    totals.set(zone, (totals.get(zone) ?? 0) + toNumber(lead.value))
  }

  const entries = ZONES_BY_STATE.map(([zone]) => zone)
    .filter((zone) => zone !== 'Lain' || (totals.get(zone) ?? 0) > 0)
    .map((zone) => ({ zone, value: totals.get(zone) ?? 0 }))
    .sort((a, b) => b.value - a.value)

  return { entries, total: entries.reduce((sum, entry) => sum + entry.value, 0) }
}

export interface AgentDashboardStat {
  name: string
  leads: number
  closed: number
  pax: number
  sales: number
}

/** Matches legacy `agentDashStat` (`public/index.html:1859-1861`). */
export function agentDashboardStat(
  leads: readonly DashboardLead[],
  user: VisibilityUser | null,
  range: DashboardRange,
  name: string,
): AgentDashboardStat {
  const createdLeads = leadsInDashboardRange(leads, user, range).filter((lead) => lead.agent === name)
  const closedLeads = closedLeadsInDashboardRange(leads, user, range).filter((lead) => lead.agent === name)
  return {
    name,
    leads: createdLeads.length,
    closed: closedLeads.length,
    pax: closedLeads.reduce((sum, lead) => sum + leadPaxCount(lead), 0),
    sales: closedLeads.reduce((sum, lead) => sum + toNumber(lead.value), 0),
  }
}

/**
 * The dashboard's own top-N-by-sales mini-leaderboard ("Papan Pendahulu") —
 * matches legacy's inline `lb` computation inside `renderDash`
 * (`public/index.html:1982`). Distinct from ticket 13's standalone Team
 * screen, which ranks by a full calendar month rather than an arbitrary
 * dashboard range and carries its own richer stats.
 */
export function topAgentsByDashboardRange(
  leads: readonly DashboardLead[],
  agentNames: readonly string[],
  user: VisibilityUser | null,
  range: DashboardRange,
  limit = 5,
): AgentDashboardStat[] {
  return agentNames
    .map((name) => agentDashboardStat(leads, user, range, name))
    .sort((a, b) => b.sales - a.sales)
    .slice(0, limit)
}
