import { useMemo } from 'react'
import type { Firestore } from 'firebase/firestore'
import { useCollection } from './use-collection'
import { useDoc } from './use-doc'
import { subscribeToLeads, type LeadRecord } from '../db/leads'
import { subscribeToUsers } from '../db/users'
import { subscribeToPackages, type PackageRecord } from '../db/packages'
import { subscribeToCampaigns } from '../db/campaigns'
import { subscribeToStateAssignments, type ConfigInput } from '../db/config'
import { activeAgentNames } from '../domain/agents'
import { canonicalCampaigns } from '../domain/campaign-dedup'
import { visibleLeads } from '../domain/visibility'
import type { AssignableLead, StateAssignments } from '../domain/assignment'

export interface LeadFormData {
  leads: readonly LeadRecord[]
  packages: readonly PackageRecord[]
  agentNames: readonly string[]
  campaignNames: readonly string[]
  assignments: StateAssignments | null
  /** Every non-trashed lead, regardless of role — what round-robin assignment counts against. */
  assignableLeads: readonly AssignableLead[]
}

/**
 * Every live subscription the create and edit lead forms both need: active
 * agents, packages, canonical campaign names, state assignments, and the
 * round-robin-eligible lead pool. Shared so the two routes' data loading
 * can't drift out of sync with each other.
 */
export function useLeadFormData(db: Firestore): LeadFormData {
  const leads = useCollection(db, subscribeToLeads)
  const users = useCollection(db, subscribeToUsers)
  const packages = useCollection(db, subscribeToPackages)
  const campaigns = useCollection(db, subscribeToCampaigns)
  const assignments = useDoc<ConfigInput>(db, subscribeToStateAssignments)

  const agentNames = useMemo(() => activeAgentNames(users), [users])
  const campaignNames = useMemo(
    () => canonicalCampaigns(campaigns).map((c) => String(c.name ?? '')).filter(Boolean),
    [campaigns],
  )
  // Round-robin counting must ignore trashed leads, matching the legacy
  // app's `nextAgentForState` (which only ever sees `allLeads`, never
  // `trashedLeads`) — `visibleLeads(leads, null)` gives every non-deleted
  // lead regardless of role, which is what a global assignment count needs.
  const assignableLeads = useMemo(() => visibleLeads(leads, null), [leads])

  return { leads, packages, agentNames, campaignNames, assignments, assignableLeads }
}
