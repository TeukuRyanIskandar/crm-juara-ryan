import type { LeadStatus } from './lead-status'
import { staleDays, type StalenessLead } from './stale-leads'
import { visibleLeads, type VisibilityUser } from './visibility'

const STALE_THRESHOLD_DAYS = 3
const CONTACTED_STATUS = 'Contacted'

/** The subset of a `juara_leads` document the leads-list filters read. */
export interface QueryableLead extends StalenessLead {
  name?: unknown
  phone?: unknown
  pakej?: unknown
  negeri?: unknown
  campaign?: unknown
}

export interface LeadsQueryFilters {
  q: string
  status: LeadStatus | 'all'
  agent: string
  pakej: string
  negeri: string
  campaign: string
  /** Only `Contacted` leads gone quiet 3+ days (or with no known last-touch) — the legacy list's "senyap 3 hari+" advanced-filter checkbox. */
  stale: boolean
}

function textOf(value: unknown): string {
  return value == null ? '' : String(value)
}

/**
 * Ported from the legacy app's `cocok` (`public/index.html:1763`): a
 * case-insensitive substring match across every field the leads list
 * searches.
 */
export function matchesSearch(lead: QueryableLead, q: string): boolean {
  if (!q.trim()) return true
  const haystack = [lead.name, lead.phone, lead.negeri, lead.pakej, lead.agent, lead.campaign]
    .map(textOf)
    .join(' ')
    .toLowerCase()
  return haystack.includes(q.trim().toLowerCase())
}

/**
 * The leads-list screen's full filter chain — status chip, advanced filters
 * (agent/pakej/negeri/campaign/stale), and search — ported from the legacy
 * app's `leadsTapis` (`public/index.html:2009-2025`), minus its
 * `followupMode` branch (a separate view, out of this ticket's scope).
 * Applies role-based visibility itself (via `visibility.ts`) rather than
 * trusting the caller to pre-filter, matching every other selector ticket 07
 * introduced.
 */
export function queryLeads<T extends QueryableLead>(
  leads: readonly T[],
  user: VisibilityUser | null,
  filters: LeadsQueryFilters,
  now: Date = new Date(),
): T[] {
  return visibleLeads(leads, user).filter((lead) => {
    if (filters.status !== 'all' && lead.status !== filters.status) return false
    if (filters.agent && lead.agent !== filters.agent) return false
    if (filters.pakej && lead.pakej !== filters.pakej) return false
    if (filters.negeri && lead.negeri !== filters.negeri) return false
    if (filters.campaign && lead.campaign !== filters.campaign) return false

    if (filters.stale) {
      if (lead.status !== CONTACTED_STATUS) return false
      const days = staleDays(lead, now)
      if (days !== null && days < STALE_THRESHOLD_DAYS) return false
    }

    return matchesSearch(lead, filters.q)
  })
}
