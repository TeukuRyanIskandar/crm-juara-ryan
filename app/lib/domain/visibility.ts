import type { Role } from './roles'

/** The subset of the signed-in user the visibility check reads. */
export interface VisibilityUser {
  role: Role
  name: string
}

/**
 * The subset of a `juara_leads` document the visibility check reads. Carries
 * an index signature (matching `LeadRecord`'s own untyped shape) so a real
 * `db/leads.ts` record can be passed straight through without a cast — an
 * interface of only optional properties and no index signature is a "weak
 * type" TypeScript rejects unless the argument shares a property *name*,
 * which a plain `{ _id, ...fields }` record never does with `agent`/`deleted`
 * alone.
 */
export interface OwnedLead {
  agent?: unknown
  deleted?: unknown
  [field: string]: unknown
}

/**
 * Leads a user is allowed to see. This is the one place other selectors
 * (`stale-leads.ts`, `dashboard-aggregation.ts`) route every `juara_leads`
 * read through, so the gate can't be skipped by calling them directly on an
 * unfiltered stream.
 *
 * Two rules, both ported from the legacy app:
 * - Soft-deleted leads are never visible to anyone, matching the legacy
 *   app's subscription-time split of `allLeads` (`deleted !== true`) from
 *   `trashedLeads` (`deleted === true`) (`public/index.html:2854-2855`) — every
 *   legacy selector reads only `allLeads`, so a trashed lead never reaches
 *   them. The recycle-bin screen (ticket 22) reads trashed leads separately.
 * - An agent sees only leads where `agent` matches their own name; a manager
 *   (admin/superadmin) sees every non-trashed lead — matching the legacy
 *   app's `visLeads` (`public/index.html:1594`). A missing user (not yet
 *   signed in) also sees every non-trashed lead, matching the legacy
 *   `(CU && CU.role === 'agent')` guard.
 */
export function visibleLeads<T extends OwnedLead>(leads: readonly T[], user: VisibilityUser | null): readonly T[] {
  const active = leads.filter((lead) => lead.deleted !== true)
  if (!user || user.role !== 'agent') return active
  return active.filter((lead) => lead.agent === user.name)
}
