import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useAuth } from '../../lib/auth/auth-context'
import { useLeadFormData } from '../../lib/hooks/use-lead-form-data'
import { visibleLeads } from '../../lib/domain/visibility'
import { LeadForm } from '../../components/leads/LeadForm'

export const Route = createFileRoute('/_authenticated/leads_/$leadId/edit')({ component: LeadEditRoute })

function LeadEditRoute() {
  const auth = useAuth()
  const { firebase } = Route.useRouteContext()
  const { leadId } = Route.useParams()
  const navigate = useNavigate()

  const { leads, packages, agentNames, campaignNames, assignments, assignableLeads } = useLeadFormData(firebase.db)

  if (auth.status !== 'authenticated') return null

  // A lead an agent can't see (not theirs, or soft-deleted) resolves the same
  // as "not found" — matching `visibleLeads`' role gate everywhere else in the app.
  const editableLead = visibleLeads(leads, auth.user).find((l) => l._id === leadId)

  if (!editableLead) {
    return (
      <div className="lead-form-screen" data-testid="lead-edit-not-found">
        <div className="lead-form-title">Lead tidak ditemui</div>
      </div>
    )
  }

  return (
    <div className="lead-form-screen" data-testid="lead-edit-screen">
      <div className="lead-form-title">Kemaskini Lead</div>
      <div className="card lead-form-card">
        <LeadForm
          db={firebase.db}
          currentUser={auth.user}
          agentNames={agentNames}
          packages={packages}
          campaignNames={campaignNames}
          assignments={assignments}
          leads={assignableLeads}
          lead={editableLead}
          onSaved={() => navigate({ to: '/leads' })}
        />
      </div>
    </div>
  )
}
