import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useMemo } from 'react'
import { useAuth } from '../../lib/auth/auth-context'
import { useCollection } from '../../lib/hooks/use-collection'
import { useDoc } from '../../lib/hooks/use-doc'
import { subscribeToLeads } from '../../lib/db/leads'
import { subscribeToUsers } from '../../lib/db/users'
import { subscribeToPackages } from '../../lib/db/packages'
import { subscribeToCampaigns } from '../../lib/db/campaigns'
import { subscribeToStateAssignments, type ConfigInput } from '../../lib/db/config'
import { activeAgentNames } from '../../lib/domain/agents'
import { canonicalCampaigns } from '../../lib/domain/campaign-dedup'
import { visibleLeads } from '../../lib/domain/visibility'
import { LeadForm } from '../../components/leads/LeadForm'

export const Route = createFileRoute('/_authenticated/leads_/new')({ component: LeadCreateRoute })

function LeadCreateRoute() {
  const auth = useAuth()
  const { firebase } = Route.useRouteContext()
  const navigate = useNavigate()

  const leads = useCollection(firebase.db, subscribeToLeads)
  const users = useCollection(firebase.db, subscribeToUsers)
  const packages = useCollection(firebase.db, subscribeToPackages)
  const campaigns = useCollection(firebase.db, subscribeToCampaigns)
  const assignments = useDoc<ConfigInput>(firebase.db, subscribeToStateAssignments)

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

  if (auth.status !== 'authenticated') return null

  return (
    <div className="lead-form-screen" data-testid="lead-create-screen">
      <div className="lead-form-title">Tambah Lead Baru</div>
      <div className="card lead-form-card">
        <LeadForm
          db={firebase.db}
          currentUser={auth.user}
          agentNames={agentNames}
          packages={packages}
          campaignNames={campaignNames}
          assignments={assignments}
          leads={assignableLeads}
          onCreated={() => navigate({ to: '/leads' })}
        />
      </div>
    </div>
  )
}
