import { toInstant, type FirestoreDateInput } from './date'
import { visibleLeads, type OwnedLead, type VisibilityUser } from './visibility'

/** The subset of a `juara_leads` document stale-lead detection reads. */
export interface StalenessLead extends OwnedLead {
  status?: unknown
  updatedAt?: unknown
  createdAt?: unknown
  date?: unknown
}

const DAY_MS = 86400000
const STALE_THRESHOLD_DAYS = 3
/** A parsed last-touch date older than this is treated as bad data, not a real timestamp — matches the legacy app's `d.getFullYear() < 2020` guard. */
const MIN_VALID_YEAR = 2020
const CONTACTED_STATUS = 'Contacted'

/**
 * When a lead was last touched, or `null` if that can't be determined —
 * matching the legacy app's `leadLastTouch` (`public/index.html:1599-1604`).
 * Falls back through `updatedAt` -> `createdAt` -> `date`, and treats an
 * unparseable or implausible (pre-2020) value as "unknown" rather than 0.
 */
export function lastTouchInstant(lead: StalenessLead): Date | null {
  const raw = (lead.updatedAt || lead.createdAt || lead.date) as FirestoreDateInput
  const instant = toInstant(raw)
  if (!instant || instant.getFullYear() < MIN_VALID_YEAR) return null
  return instant
}

/**
 * Whole days since a lead was last touched, or `null` if unknown — matching
 * the legacy app's day math in `staleLeads` (`public/index.html:1609`), which
 * floors elapsed real time rather than counting Malaysia calendar days.
 */
export function staleDays(lead: StalenessLead, now: Date = new Date()): number | null {
  const instant = lastTouchInstant(lead)
  return instant ? Math.floor((now.getTime() - instant.getTime()) / DAY_MS) : null
}

/** One `Contacted` lead gone quiet for 3+ days (or with no known last-touch date), oldest-touch first. */
export interface StaleLead<T> {
  lead: T
  days: number | null
}

/**
 * `Contacted` leads that have gone quiet for 3 or more days, sorted most-stale
 * first — matching the legacy app's `staleLeads` (`public/index.html:1606-1612`).
 * A lead with no determinable last-touch date is always included and sorts
 * first, matching the legacy app's `999`/`999999` sentinel treatment.
 * Applies role-based visibility itself (via `visibility.ts`) rather than
 * trusting the caller to pre-filter, matching the legacy app's own function,
 * which applies its own inline role check rather than composing `visLeads()`.
 */
export function staleLeads<T extends StalenessLead>(
  leads: readonly T[],
  user: VisibilityUser | null,
  now: Date = new Date(),
): StaleLead<T>[] {
  return visibleLeads(leads, user)
    .filter((lead) => lead.status === CONTACTED_STATUS)
    .map((lead) => ({ lead, days: staleDays(lead, now) }))
    .filter((entry) => entry.days === null || entry.days >= STALE_THRESHOLD_DAYS)
    .sort((a, b) => (b.days ?? Number.MAX_SAFE_INTEGER) - (a.days ?? Number.MAX_SAFE_INTEGER))
}
