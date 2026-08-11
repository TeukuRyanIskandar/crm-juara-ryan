import { createFileRoute, Link, useNavigate, type SearchSchemaInput } from '@tanstack/react-router'
import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '../../lib/auth/auth-context'
import { useCollection } from '../../lib/hooks/use-collection'
import { subscribeToLeads, type LeadRecord } from '../../lib/db/leads'
import { subscribeToUsers } from '../../lib/db/users'
import { subscribeToPackages } from '../../lib/db/packages'
import { subscribeToCampaigns } from '../../lib/db/campaigns'
import { activeAgentNames } from '../../lib/domain/agents'
import { canonicalCampaigns } from '../../lib/domain/campaign-dedup'
import { queryLeads, type LeadsQueryFilters } from '../../lib/domain/leads-query'
import { visibleLeads } from '../../lib/domain/visibility'
import { LEAD_STATUSES, isLeadStatus, type LeadStatus } from '../../lib/domain/lead-status'
import { STATES } from '../../lib/domain/geography'

const PAGE_SIZE = 12

export interface LeadsSearch {
  q: string
  status: 'all' | LeadStatus
  agent: string
  pakej: string
  negeri: string
  campaign: string
  stale: boolean
  page: number
}

const DEFAULT_SEARCH: LeadsSearch = {
  q: '',
  status: 'all',
  agent: '',
  pakej: '',
  negeri: '',
  campaign: '',
  stale: false,
  page: 1,
}

function normalizePage(raw: unknown): number {
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : NaN
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : DEFAULT_SEARCH.page
}

function normalizeString(raw: unknown, fallback: string): string {
  return typeof raw === 'string' ? raw : fallback
}

export const Route = createFileRoute('/_authenticated/leads')({
  validateSearch: (search: Partial<LeadsSearch> & SearchSchemaInput): LeadsSearch => ({
    q: normalizeString(search.q, DEFAULT_SEARCH.q),
    status: search.status === 'all' || isLeadStatus(search.status) ? search.status : DEFAULT_SEARCH.status,
    agent: normalizeString(search.agent, DEFAULT_SEARCH.agent),
    pakej: normalizeString(search.pakej, DEFAULT_SEARCH.pakej),
    negeri: normalizeString(search.negeri, DEFAULT_SEARCH.negeri),
    campaign: normalizeString(search.campaign, DEFAULT_SEARCH.campaign),
    stale: search.stale === true,
    page: normalizePage(search.page),
  }),
  component: LeadsListRoute,
})

function formatRM(value: unknown): string {
  const n = typeof value === 'number' ? value : parseFloat(String(value))
  if (!n) return '—'
  return new Intl.NumberFormat('en-MY', { style: 'currency', currency: 'MYR', maximumFractionDigits: 0 }).format(n)
}

function formatDate(value: unknown): string {
  if (typeof value !== 'string' && typeof value !== 'number') return '—'
  const d = new Date(value)
  if (isNaN(d.getTime())) return '—'
  return new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium' }).format(d)
}

function LeadsListRoute() {
  const auth = useAuth()
  const { firebase } = Route.useRouteContext()
  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })

  const leads = useCollection(firebase.db, subscribeToLeads)
  const users = useCollection(firebase.db, subscribeToUsers)
  const packages = useCollection(firebase.db, subscribeToPackages)
  const campaigns = useCollection(firebase.db, subscribeToCampaigns)

  const user = auth.status === 'authenticated' ? auth.user : null
  const isAgent = user?.role === 'agent'

  const agentNames = useMemo(() => activeAgentNames(users), [users])
  const packageNames = useMemo(
    () => Array.from(new Set(packages.map((p) => String(p.name ?? '')).filter(Boolean))),
    [packages],
  )
  const campaignNames = useMemo(
    () => canonicalCampaigns(campaigns).map((c) => String(c.name ?? '')).filter(Boolean),
    [campaigns],
  )

  const filters: LeadsQueryFilters = useMemo(
    () => ({
      q: search.q,
      status: search.status,
      agent: search.agent,
      pakej: search.pakej,
      negeri: search.negeri,
      campaign: search.campaign,
      stale: search.stale,
    }),
    [search.q, search.status, search.agent, search.pakej, search.negeri, search.campaign, search.stale],
  )

  const visible = useMemo(() => visibleLeads(leads, user), [leads, user])
  const statusCounts = useMemo(() => {
    const counts: Partial<Record<LeadStatus, number>> = {}
    for (const status of LEAD_STATUSES) counts[status] = visible.filter((lead) => lead.status === status).length
    return counts
  }, [visible])

  const filtered = useMemo(() => queryLeads(leads, user, filters), [leads, user, filters])

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const page = Math.min(search.page, totalPages)
  const pageItems = useMemo(
    () => filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [filtered, page],
  )

  function updateSearch(patch: Partial<LeadsSearch>, resetPage = true) {
    navigate({
      replace: true,
      search: (prev) => ({ ...prev, ...patch, ...(resetPage ? { page: 1 } : {}) }),
    })
  }

  return (
    <div className="leads-screen" data-testid="leads-screen">
      <div className="leads-toolbar">
        <div className="leads-toolbar-top">
          <SearchBox value={search.q} onChange={(q) => updateSearch({ q })} />
          <Link to="/leads/new" className="btn-b leads-add-link">
            Tambah Lead
          </Link>
        </div>

        <div className="leads-chips" role="tablist" aria-label="Tapis status">
          <StatusChip
            label="Semua"
            count={visible.length}
            active={search.status === 'all'}
            onClick={() => updateSearch({ status: 'all' })}
          />
          {LEAD_STATUSES.map((status) => (
            <StatusChip
              key={status}
              label={status}
              count={statusCounts[status] ?? 0}
              active={search.status === status}
              onClick={() => updateSearch({ status })}
            />
          ))}
        </div>

        <div className="leads-advanced">
          {isAgent ? null : (
            <select
              aria-label="Tapis agent"
              value={search.agent}
              onChange={(e) => updateSearch({ agent: e.target.value })}
            >
              <option value="">Semua agent</option>
              {agentNames.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          )}

          <select aria-label="Tapis pakej" value={search.pakej} onChange={(e) => updateSearch({ pakej: e.target.value })}>
            <option value="">Semua pakej</option>
            {packageNames.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>

          <select aria-label="Tapis negeri" value={search.negeri} onChange={(e) => updateSearch({ negeri: e.target.value })}>
            <option value="">Semua negeri</option>
            {STATES.map((state) => (
              <option key={state} value={state}>
                {state}
              </option>
            ))}
          </select>

          <select
            aria-label="Tapis kempen"
            value={search.campaign}
            onChange={(e) => updateSearch({ campaign: e.target.value })}
          >
            <option value="">Semua kempen</option>
            {campaignNames.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>

          <label className="leads-stale-check">
            <input
              type="checkbox"
              checked={search.stale}
              onChange={(e) => updateSearch({ stale: e.target.checked })}
            />
            Hanya lead senyap 3 hari+
          </label>

          <button type="button" className="leads-reset" onClick={() => updateSearch(DEFAULT_SEARCH)}>
            Set semula
          </button>
        </div>
      </div>

      <div className="card leads-table-card">
        {pageItems.length ? (
          <>
            <div className="leads-table-wrap">
              <table className="leads-table">
                <thead>
                  <tr>
                    <th>Pelanggan</th>
                    <th>Pakej &amp; Pax</th>
                    <th>Agent</th>
                    <th>Nilai</th>
                    <th>Status</th>
                    <th>Dikemaskini</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((lead) => (
                    <LeadRow key={lead._id} lead={lead} />
                  ))}
                </tbody>
              </table>
            </div>
            <div className="leads-tfoot">
              <div>
                Menunjukkan <b>{pageItems.length}</b> daripada {filtered.length} lead
              </div>
              <Pagination page={page} totalPages={totalPages} onChange={(next) => updateSearch({ page: next }, false)} />
            </div>
          </>
        ) : (
          <div className="leads-empty">
            <div className="leads-empty-title">Tiada lead ditemui</div>
            <div className="leads-empty-sub">Cuba tukar penapis atau kosongkan carian di atas</div>
          </div>
        )}
      </div>
    </div>
  )
}

function SearchBox({ value, onChange }: { value: string; onChange: (q: string) => void }) {
  const [draft, setDraft] = useState(value)

  useEffect(() => setDraft(value), [value])

  useEffect(() => {
    if (draft === value) return
    const id = setTimeout(() => onChange(draft), 300)
    return () => clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft])

  return (
    <input
      className="leads-search"
      type="search"
      placeholder="Cari nama, telefon, pakej, agent..."
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      aria-label="Cari lead"
    />
  )
}

function StatusChip({
  label,
  count,
  active,
  onClick,
}: {
  label: string
  count: number
  active: boolean
  onClick: () => void
}) {
  return (
    <button type="button" className={`chip${active ? ' active' : ''}`} onClick={onClick}>
      {label} <span className="chip-count">{count}</span>
    </button>
  )
}

function LeadRow({ lead }: { lead: LeadRecord }) {
  const status = typeof lead.status === 'string' ? lead.status : 'New'
  return (
    <tr>
      <td>
        <Link
          to="/leads/$leadId/edit"
          params={{ leadId: lead._id }}
          className="ld-name ld-name-link"
          title="Klik untuk kemaskini lead"
        >
          {String(lead.name ?? '—')}
        </Link>
        <div className="ld-meta">
          {String(lead.phone ?? '—')} · {String(lead.negeri ?? '—')}
        </div>
      </td>
      <td>
        <div>{String(lead.pakej ?? '—')}</div>
        <div className="ld-meta">{parseInt(String(lead.pax), 10) || 1} pax</div>
      </td>
      <td>{String(lead.agent ?? '—')}</td>
      <td>{formatRM(lead.value)}</td>
      <td>
        <span className={`pill pill-${status.toLowerCase().replace(/\s+/g, '-')}`}>{status}</span>
      </td>
      <td>{formatDate(lead.updatedAt ?? lead.createdAt)}</td>
    </tr>
  )
}

function Pagination({
  page,
  totalPages,
  onChange,
}: {
  page: number
  totalPages: number
  onChange: (page: number) => void
}) {
  const start = Math.max(1, Math.min(page - 1, totalPages - 2))
  const numbers = Array.from({ length: Math.min(3, totalPages) }, (_, i) => start + i)

  return (
    <div className="leads-pagination">
      <button type="button" disabled={page <= 1} onClick={() => onChange(page - 1)}>
        Sebelum
      </button>
      {numbers.map((n) => (
        <button key={n} type="button" className={n === page ? 'active' : ''} onClick={() => onChange(n)}>
          {n}
        </button>
      ))}
      <button type="button" disabled={page >= totalPages} onClick={() => onChange(page + 1)}>
        Seterusnya
      </button>
    </div>
  )
}
