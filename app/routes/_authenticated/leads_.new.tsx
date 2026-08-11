import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useAuth } from '../../lib/auth/auth-context'
import { useLeadFormData } from '../../lib/hooks/use-lead-form-data'
import { LeadForm } from '../../components/leads/LeadForm'

export const Route = createFileRoute('/_authenticated/leads_/new')({ component: LeadCreateRoute })

function LeadCreateRoute() {
  const auth = useAuth()
  const { firebase } = Route.useRouteContext()
  const navigate = useNavigate()

  const { packages, agentNames, campaignNames, assignments, assignableLeads } = useLeadFormData(firebase.db)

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
          onSaved={() => navigate({ to: '/leads' })}
        />
      </div>
    </div>
  )
}
