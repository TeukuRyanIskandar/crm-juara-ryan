import { createFileRoute } from '@tanstack/react-router'
import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '../../lib/auth/auth-context'
import { useCollection } from '../../lib/hooks/use-collection'
import { subscribeToLeads, updateLead, type LeadRecord } from '../../lib/db/leads'
import { subscribeToPackages, type PackageRecord } from '../../lib/db/packages'
import { LEAD_STATUSES, type LeadStatus } from '../../lib/domain/lead-status'
import { buildStatusChangePatch, pipelineColumns } from '../../lib/domain/pipeline'
import { toNumber } from '../../lib/domain/numeric'
import { formatRM } from '../../lib/format'
import { titleCaseName } from '../../lib/domain/agents'

export const Route = createFileRoute('/_authenticated/pipeline')({ component: PipelineRoute })

/** Matches the legacy pipeline's dot colors per status (`PILL[status].dot`, `public/index.html:1450-1458`). */
const STATUS_DOT_COLOR: Record<LeadStatus, string> = {
  New: '#2563eb',
  Contacted: '#7c3aed',
  Quoted: '#d97706',
  'Follow Up': '#0e7490',
  Appointed: '#be185d',
  Closed: '#16a34a',
  Lost: '#dc2626',
}

/** Turns a status into a DOM-id-safe fragment, matching the legacy pipeline's own convention (`'col-' + s.replace(' ','_')`, `public/index.html:2138`). */
function statusSlug(status: LeadStatus): string {
  return status.replace(/\s+/g, '-')
}

function columnTotal(leads: readonly LeadRecord[]): number {
  return leads.reduce((sum, lead) => sum + toNumber(lead.value), 0)
}

function PipelineRoute() {
  const auth = useAuth()
  const { firebase } = Route.useRouteContext()

  const leads = useCollection(firebase.db, subscribeToLeads)

  // Not `useCollection`: a Closed drop with no existing value auto-fills it
  // from package price × pax (see `buildStatusChangePatch`), so this route
  // additionally needs to know whether `packages` reflects a real snapshot
  // yet — `useCollection` alone can't distinguish "loaded, zero packages"
  // from "not loaded yet, still `[]`", and computing the auto-fill against
  // the latter would silently write a wrong (too-low) value.
  const [packages, setPackages] = useState<PackageRecord[]>([])
  const [packagesLoaded, setPackagesLoaded] = useState(false)
  useEffect(() => {
    setPackagesLoaded(false)
    return subscribeToPackages(firebase.db, (list) => {
      setPackages(list)
      setPackagesLoaded(true)
    })
  }, [firebase.db])

  const [draggedId, setDraggedId] = useState<string | null>(null)
  const [overStatus, setOverStatus] = useState<LeadStatus | null>(null)
  const [error, setError] = useState<string | null>(null)

  const user = auth.status === 'authenticated' ? auth.user : null
  const columns = useMemo(() => pipelineColumns(leads, user), [leads, user])

  function handleDrop(status: LeadStatus) {
    setOverStatus(null)
    const id = draggedId
    setDraggedId(null)
    if (!id || !user) return

    const lead = leads.find((l) => l._id === id)
    if (!lead) return

    // Only the Closed-with-no-existing-value auto-fill reads `packages`; every
    // other transition (including Closed on an already-valued lead) is safe to
    // apply even before that subscription's first snapshot has arrived.
    if (status === 'Closed' && !lead.value && !packagesLoaded) return

    setError(null)
    const patch = buildStatusChangePatch(lead, status, user.name, packages, new Date().toISOString())
    if (!patch) return

    updateLead(firebase.db, lead._id, patch).catch((err: unknown) => {
      setError(err instanceof Error ? err.message : 'Ralat tidak diketahui.')
    })
  }

  return (
    <div className="pipeline-screen" data-testid="pipeline-screen">
      <div className="pipeline-title">Sales Pipeline</div>

      {error ? (
        <div className="lead-form-error" role="alert">
          {error}
        </div>
      ) : null}

      <div className="pipe">
        {LEAD_STATUSES.map((status) => {
          const columnLeads = columns[status]
          const slug = statusSlug(status)
          return (
            <div
              key={status}
              className={`col${overStatus === status ? ' over' : ''}`}
              data-testid={`pipeline-column-${slug}`}
              onDragOver={(e) => {
                e.preventDefault()
                setOverStatus(status)
              }}
              onDragLeave={() => setOverStatus((prev) => (prev === status ? null : prev))}
              onDrop={(e) => {
                e.preventDefault()
                handleDrop(status)
              }}
            >
              <div className="col-hd">
                <span className="col-dot" style={{ background: STATUS_DOT_COLOR[status] }} />
                <div className="col-tt">{status}</div>
                <div className="col-ct">{columnLeads.length}</div>
              </div>
              <div className="col-total">{formatRM(columnTotal(columnLeads))}</div>
              <div className="col-cards">
                {columnLeads.length ? (
                  columnLeads.map((lead) => (
                    <div
                      key={lead._id}
                      className="pcard"
                      data-testid={`pipeline-card-${lead._id}`}
                      draggable
                      onDragStart={() => setDraggedId(lead._id)}
                      onDragEnd={() => {
                        setDraggedId(null)
                        setOverStatus(null)
                      }}
                    >
                      <div className="pc-name">{String(lead.name ?? '—')}</div>
                      <div className="pc-state">
                        {String(lead.negeri ?? '—')} · {titleCaseName(lead.agent) || '—'}
                      </div>
                      <div className="pc-ft">
                        <div className="pc-pk">{String(lead.pakej ?? '—')}</div>
                        <div className="pc-val">{formatRM(lead.value)}</div>
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="col-empty">Tiada lead</div>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
