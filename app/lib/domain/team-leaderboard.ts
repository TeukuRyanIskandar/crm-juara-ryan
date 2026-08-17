// The Team screen's monthly per-agent stats and ranking — ported from the
// legacy app's `agenStatBulan` (`public/index.html:1660-1664`) and the live
// Team screen's ranking sort (`public/index.html:4302`). This is the *shipped*
// Team screen, not the older `renderTeam` at `public/index.html:2149`: like the
// dashboard, the page-navigation table had captured the original function
// reference, and the patch author who redesigned the Team screen manually
// re-assigned `PAGES.team.r` (`public/index.html:4366`) — so the redesign is
// what users actually see today, and the thing this port matches.
//
// Distinct from ticket 12's `dashboard-metrics.ts`, which aggregates over an
// arbitrary dashboard date range: the Team screen is calendar-month-based
// (`curMo()`), reading leads created in, and closed in, the current Malaysia
// month only — no preset range, no spend/CPL/ROAS.

import { isInMalaysiaMonth, type FirestoreDateInput } from './date'
import { toNumber } from './numeric'
import { visibleLeads, type OwnedLead, type VisibilityUser } from './visibility'

/** The subset of a `juara_leads` document the Team leaderboard reads. */
export interface LeaderboardLead extends OwnedLead {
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
function leadCreatedRaw(lead: LeaderboardLead): FirestoreDateInput {
  return (lead.createdAt || lead.date || lead.updatedAt) as FirestoreDateInput
}

/** When a lead was closed, matching the legacy app's `closedDate` (`public/index.html:1592`). */
function leadClosedRaw(lead: LeaderboardLead): FirestoreDateInput {
  return (lead.closedAt || lead.updatedAt || lead.date || lead.createdAt) as FirestoreDateInput
}

/** Matches the legacy app's `leadPax` (`public/index.html:1598`). */
function leadPaxCount(lead: LeaderboardLead): number {
  return parseInt(String(lead.pax), 10) || 1
}

/** One agent's monthly performance figures — matches legacy `agenStatBulan`'s return shape (`public/index.html:1660-1664`). */
export interface AgentMonthlyStat {
  name: string
  leads: number
  closed: number
  pax: number
  sales: number
}

/**
 * One agent's figures for a Malaysia calendar month — matches the legacy
 * app's `agenStatBulan` (`public/index.html:1660-1664`): leads created in the
 * month by this agent, and `Closed` leads closed in the month by this agent,
 * with pax/sales summed over the closed leads only.
 *
 * Applies role-based visibility itself (via `visibility.ts`) rather than
 * trusting the caller to pre-filter, matching the legacy app's `leadsMonth`/
 * `salesMonth`, which both compose `visLeads()` internally — so an agent
 * viewing the Team screen only ever sees their own leads counted, exactly as
 * today.
 */
export function agentMonthlyStat(
  leads: readonly LeaderboardLead[],
  user: VisibilityUser | null,
  name: string,
  month: number,
  year: number,
): AgentMonthlyStat {
  const visible = visibleLeads(leads, user)
  const created = visible.filter(
    (lead) => lead.agent === name && isInMalaysiaMonth(leadCreatedRaw(lead), month, year),
  )
  const closed = visible.filter(
    (lead) =>
      lead.agent === name &&
      lead.status === CLOSED_STATUS &&
      isInMalaysiaMonth(leadClosedRaw(lead), month, year),
  )
  return {
    name,
    leads: created.length,
    closed: closed.length,
    pax: closed.reduce((sum, lead) => sum + leadPaxCount(lead), 0),
    sales: closed.reduce((sum, lead) => sum + toNumber(lead.value), 0),
  }
}

/**
 * Every agent's monthly stat, ranked exactly as the shipped Team screen sorts
 * its leaderboard (`public/index.html:4302`): sales descending, then closed
 * descending, then leads descending, then name ascending.
 *
 * `names` is the already zone/search-filtered agent list the caller wants
 * ranked — matching the legacy screen, which filters `ALL_AGENTS` before
 * ranking (`public/index.html:4290-4294`) but still sizes each agent's
 * per-person target from the *full* active-agent count (see the route).
 */
export function rankAgentsByMonth(
  leads: readonly LeaderboardLead[],
  user: VisibilityUser | null,
  names: readonly string[],
  month: number,
  year: number,
): AgentMonthlyStat[] {
  return names
    .map((name) => agentMonthlyStat(leads, user, name, month, year))
    .sort(
      (a, b) =>
        b.sales - a.sales || b.closed - a.closed || b.leads - a.leads || a.name.localeCompare(b.name),
    )
}