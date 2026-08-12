import { LEAD_STATUSES, type LeadStatus } from './lead-status'
import { SCHOOL_HOLIDAY_SURCHARGE_PER_PAX } from './pricing'
import { toNumber } from './numeric'
import { visibleLeads, type OwnedLead, type VisibilityUser } from './visibility'

/** The subset of a `juara_leads` document a drag-triggered status change reads. */
export interface PipelineLead extends OwnedLead {
  status?: unknown
  value?: unknown
  pakej?: unknown
  pax?: unknown
  cutiSekolah?: unknown
  activityLog?: unknown
}

/** The subset of a `juara_packages` document the auto-price fallback below reads. */
export interface PipelinePackage {
  name?: unknown
  price?: unknown
  [field: string]: unknown
}

/**
 * Every visible lead bucketed by its pipeline column, in `LEAD_STATUSES`
 * order. Applies role-based visibility itself (via `visibility.ts`) rather
 * than trusting the caller to pre-filter, matching every selector ticket 07
 * introduced. A lead with an unrecognized/missing `status` is dropped from
 * every column rather than defaulting anywhere, since the pipeline board has
 * no "unknown" column to put it in.
 */
export function pipelineColumns<T extends PipelineLead>(
  leads: readonly T[],
  user: VisibilityUser | null,
): Record<LeadStatus, T[]> {
  const visible = visibleLeads(leads, user)
  const columns = Object.fromEntries(LEAD_STATUSES.map((status) => [status, [] as T[]])) as Record<LeadStatus, T[]>
  for (const lead of visible) {
    if (lead.status === undefined) continue
    const status = lead.status as LeadStatus
    if (status in columns) columns[status].push(lead)
  }
  return columns
}

/**
 * The write a drag-and-drop status change makes, ported from the legacy
 * app's `tukarStatus` (`public/index.html:3386-3396`, invoked from `dropCol`
 * at `public/index.html:3532-3538`). Returns `null` when the lead is already
 * in `newStatus` — the legacy function's own no-op guard — so a caller never
 * writes a redundant activity-log entry for dropping a card back onto its
 * own column.
 */
export function buildStatusChangePatch(
  lead: PipelineLead,
  newStatus: LeadStatus,
  actorName: string,
  packages: readonly PipelinePackage[],
  now: string,
): Record<string, unknown> | null {
  if (lead.status === newStatus) return null

  const activityLog = Array.isArray(lead.activityLog) ? lead.activityLog : []
  const patch: Record<string, unknown> = {
    status: newStatus,
    updatedAt: now,
    activityLog: [...activityLog, { t: now, by: actorName, act: `Status → ${newStatus}` }],
  }

  if (newStatus === 'Closed') {
    patch.closedAt = now
    // Legacy quirk preserved on purpose: a lead dropped onto Closed with no
    // value yet gets one auto-filled from a flat package-price × pax
    // formula — simpler than the room-mix-aware calculation `pricing.ts`'s
    // `calculatePackagePrice` does for the lead form, since a drag gesture
    // carries no room-mix context to recompute from.
    if (!lead.value) {
      const pkg = packages.find((p) => p.name === lead.pakej)
      const rate = toNumber(pkg?.price) + (lead.cutiSekolah ? SCHOOL_HOLIDAY_SURCHARGE_PER_PAX : 0)
      const pax = Math.max(1, parseInt(String(lead.pax), 10) || 1)
      patch.value = rate * pax
    }
  }

  return patch
}
