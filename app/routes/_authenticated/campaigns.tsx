import { createFileRoute, useNavigate, type SearchSchemaInput } from '@tanstack/react-router'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useAuth } from '../../lib/auth/auth-context'
import { useCollection } from '../../lib/hooks/use-collection'
import {
  subscribeToCampaignHistory,
  subscribeToCampaigns,
  updateCampaign,
  deleteCampaign,
  addCampaign,
  type CampaignRecord,
  type CampaignHistoryRecord,
  type CampaignInput,
} from '../../lib/db/campaigns'
import { subscribeToLeads, type LeadRecord } from '../../lib/db/leads'
import { subscribeToPackages } from '../../lib/db/packages'
import {
  buildCampaignCleanupPatches,
  campAktif,
  campSpendFor,
  spendMonthInfo,
  type CampaignHistoryLike,
  type CampaignLeadLike,
} from '../../lib/domain/campaigns'
import { canonicalCampaigns, normalizeCampaignName, type CanonicalCampaign } from '../../lib/domain/campaign-dedup'
import { getMalaysiaToday, isInMalaysiaMonth, type FirestoreDateInput } from '../../lib/domain/date'
import { toNumber } from '../../lib/domain/numeric'
import { visibleLeads } from '../../lib/domain/visibility'
import { formatRM } from '../../lib/format'

export interface CampaignsSearch {
  filter: 'semua' | 'Aktif' | 'Tamat'
  q: string
}

const DEFAULT_SEARCH: CampaignsSearch = { filter: 'semua', q: '' }

const MON = ['Jan', 'Feb', 'Mac', 'Apr', 'Mei', 'Jun', 'Jul', 'Ogos', 'Sep', 'Okt', 'Nov', 'Dis']

export const Route = createFileRoute('/_authenticated/campaigns')({
  validateSearch: (search: Partial<CampaignsSearch> & SearchSchemaInput): CampaignsSearch => ({
    filter: search.filter === 'Aktif' || search.filter === 'Tamat' ? search.filter : DEFAULT_SEARCH.filter,
    q: typeof search.q === 'string' ? search.q : DEFAULT_SEARCH.q,
  }),
  component: CampaignsRoute,
})

function CampaignsRoute() {
  const auth = useAuth()
  const { firebase } = Route.useRouteContext()
  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })

  const campaigns = useCollection(firebase.db, subscribeToCampaigns)
  const history = useCollection<CampaignHistoryRecord>(firebase.db, subscribeToCampaignHistory)
  const leads = useCollection<LeadRecord>(firebase.db, subscribeToLeads)
  const packages = useCollection(firebase.db, subscribeToPackages)

  const user = auth.status === 'authenticated' ? auth.user : null
  const isManager = user?.role === 'admin' || user?.role === 'superadmin'
  const isSuper = user?.role === 'superadmin'

  const canonical = useMemo<CanonicalCampaign[]>(() => canonicalCampaigns(campaigns), [campaigns])
  const duplicateCount = useMemo(
    () => canonical.reduce((sum, campaign) => sum + campaign._duplicateCount, 0),
    [canonical],
  )

  const today = getMalaysiaToday(new Date())
  const [year, month1based] = today.split('-').map(Number)
  const month = month1based - 1
  const isCurrentMonth = true

  const spendInfo = useMemo(
    () => spendMonthInfo(history, canonical, month, year, isCurrentMonth),
    [history, canonical, month, year, isCurrentMonth],
  )

  // Role-scoped leads — matches legacy `leadsMonth(mo, yr)` which routes
  // through `visLeads()` (`public/index.html:1594-1595`): an agent only ever
  // sees their own leads in the "Lead Dari Iklan" KPI, per-card counts, CPL,
  // and ROAS. Without this gate an agent would see every other agent's leads.
  const visible = useMemo(() => visibleLeads(leads, user), [leads, user])

  const monthLeads = useMemo(
    () => visible.filter((lead) => isInMalaysiaMonth(lead.createdAt as FirestoreDateInput, month, year)),
    [visible, month, year],
  )

  const closedMonthLeads = useMemo(
    () =>
      monthLeads.filter(
        (lead) => lead.status === 'Closed' && isInMalaysiaMonth(lead.closedAt as FirestoreDateInput, month, year),
      ),
    [monthLeads, month, year],
  )

  const totalSales = useMemo(
    () => closedMonthLeads.reduce((sum, lead) => sum + toNumber(lead.value), 0),
    [closedMonthLeads],
  )
  const avgCpl = spendInfo.available && monthLeads.length
    ? Math.round(spendInfo.value / monthLeads.length)
    : null
  const overallRoas = spendInfo.available && spendInfo.value > 0
    ? Math.round((totalSales / spendInfo.value) * 10) / 10
    : null

  // Period-over-period CPL delta — matches legacy `dCpl`
  // (`public/index.html:2274-2276`): the previous Malaysia calendar month's
  // CPL computed the same way as the current month's, then the percent change.
  const prevMonth = month === 0 ? 11 : month - 1
  const prevYear = month === 0 ? year - 1 : year
  const prevMonthLeads = useMemo(
    () => visible.filter((lead) => isInMalaysiaMonth(lead.createdAt as FirestoreDateInput, prevMonth, prevYear)),
    [visible, prevMonth, prevYear],
  )
  const prevSpendInfo = useMemo(
    () => spendMonthInfo(history, canonical, prevMonth, prevYear, false),
    [history, canonical, prevMonth, prevYear],
  )
  const prevCpl = prevSpendInfo.available && prevMonthLeads.length
    ? Math.round(prevSpendInfo.value / prevMonthLeads.length)
    : null
  const cplDelta = avgCpl !== null && prevCpl ? Math.round(((avgCpl - prevCpl) / prevCpl) * 100) : null

  const filtered = useMemo(() => {
    const q = search.q.trim().toLowerCase()
    return canonical.filter((campaign) => {
      const active = campAktif(campaign, today)
      if (search.filter === 'Aktif' && !active) return false
      if (search.filter === 'Tamat' && active) return false
      if (q && !String(campaign.name ?? '').toLowerCase().includes(q)) return false
      return true
    })
  }, [canonical, search.filter, search.q, today])

  const activeCount = useMemo(() => canonical.filter((campaign) => campAktif(campaign, today)).length, [canonical, today])

  function updateSearch(patch: Partial<CampaignsSearch>) {
    navigate({ replace: true, search: (prev) => ({ ...prev, ...patch }) })
  }

  const [editing, setEditing] = useState<{ id: string; campaign: CampaignRecord } | null>(null)
  const [showAdd, setShowAdd] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState<CampaignRecord | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)

  useEffect(() => {
    if (!toast) return
    const id = setTimeout(() => setToast(null), 3000)
    return () => clearTimeout(id)
  }, [toast])

  async function handleCleanupDuplicates() {
    if (!isSuper) return
    const patches = buildCampaignCleanupPatches(campaigns, new Date().toISOString())
    const total = patches.reduce((sum, patch) => sum + patch.duplicateIds.length, 0)
    if (!total) {
      setToast('Tiada kempen duplikat.')
      return
    }
    if (!window.confirm(`Bersihkan ${total} rekod kempen duplikat? Rekod utama dan data leads akan dikekalkan.`)) return
    setBusy(true)
    setError(null)
    try {
      for (const patch of patches) {
        await updateCampaign(firebase.db, patch.id, patch.patch)
        for (const dupId of patch.duplicateIds) await deleteCampaign(firebase.db, dupId)
      }
      setToast(`${total} rekod duplikat dibersihkan.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ralat tidak diketahui.')
    } finally {
      setBusy(false)
    }
  }

  async function handleDelete() {
    if (!confirmDelete) return
    setBusy(true)
    setError(null)
    try {
      await deleteCampaign(firebase.db, confirmDelete._id)
      setConfirmDelete(null)
      setToast('Kempen dipadam.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ralat tidak diketahui.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="campaigns-screen" data-testid="campaigns-screen">
      <div className="km-kpis">
        <div className="km-dark">
          <div className="km-lb">Jumlah Spend Sebenar</div>
          <div className="km-big" data-testid="km-total-spend">
            {spendInfo.available ? formatRM(spendInfo.value) : '—'}
          </div>
          <div className="km-sub">{MON[month]} {year} · tanpa anggaran</div>
        </div>
        <div className="card pad">
          <div className="km-lb">Lead Dari Iklan</div>
          <div className="km-big" data-testid="km-ads-leads">{monthLeads.length}</div>
          <div className="km-sub">{canonical.length} kempen unik · {activeCount} aktif</div>
        </div>
        <div className="card pad">
          <div className="km-lb">CPL Purata</div>
          <div className="km-big" data-testid="km-avg-cpl">{avgCpl !== null ? formatRM(avgCpl) : '—'}</div>
          <div
            className="km-sub"
            data-testid="km-cpl-source"
            style={{ color: cplDelta === null ? '#79869e' : cplDelta <= 0 ? '#15803d' : '#dc2626', fontWeight: 700 }}
          >
            {cplDelta === null
              ? spendInfo.source
              : `${cplDelta <= 0 ? '↓' : '↑'} ${Math.floor(Math.abs(cplDelta))}% vs ${MON[prevMonth]}`}
          </div>
        </div>
        <div className="card pad">
          <div className="km-lb">ROAS Keseluruhan</div>
          <div className="km-big" style={{ color: '#16a34a' }} data-testid="km-overall-roas">
            {overallRoas !== null ? `${overallRoas}×` : '—'}
          </div>
          <div className="km-sub">
            {spendInfo.available
              ? spendInfo.value > 0
                ? `${Math.round(totalSales / 1000)}K pulangan`
                : 'Spend sebenar RM 0'
              : 'Spend sebenar belum direkod'}
          </div>
        </div>
      </div>

      <div className="card">
        <div className="km-fhd">
          <div style={{ flex: 1, minWidth: 220 }}>
            <div className="ct">Senarai Kempen</div>
            <div className="cs">Satu kad bagi setiap nama kempen unik · data bulan semasa</div>
          </div>
          <span className="data-actual">Data actual sahaja</span>
          {duplicateCount > 0 ? (
            <span className="km-dup-note" data-testid="km-dup-note">
              {duplicateCount} rekod duplikat disorok
            </span>
          ) : null}
          {duplicateCount > 0 && isSuper ? (
            <button
              type="button"
              className="btn-ghost"
              data-testid="km-cleanup-btn"
              onClick={handleCleanupDuplicates}
              disabled={busy}
            >
              Bersihkan Duplikat
            </button>
          ) : null}
          <div className="leads-chips" role="tablist" aria-label="Tapis kempen">
            <button
              type="button"
              className={`as-chip${search.filter === 'semua' ? ' on' : ''}`}
              data-testid="km-chip-semua"
              onClick={() => updateSearch({ filter: 'semua' })}
            >
              <span className="sq" style={{ background: '#9aa5ba' }} />
              Semua
            </button>
            <button
              type="button"
              className={`as-chip${search.filter === 'Aktif' ? ' on' : ''}`}
              data-testid="km-chip-Aktif"
              onClick={() => updateSearch({ filter: 'Aktif' })}
            >
              <span className="sq" style={{ background: '#16a34a' }} />
              Aktif
            </button>
            <button
              type="button"
              className={`as-chip${search.filter === 'Tamat' ? ' on' : ''}`}
              data-testid="km-chip-Tamat"
              onClick={() => updateSearch({ filter: 'Tamat' })}
            >
              <span className="sq" style={{ background: '#9aa5ba' }} />
              Tamat
            </button>
          </div>
          <input
            className="leads-search km-search"
            type="search"
            placeholder="Cari kempen..."
            value={search.q}
            onChange={(e) => updateSearch({ q: e.target.value })}
            aria-label="Cari kempen"
          />
          {isManager ? (
            <button
              type="button"
              className="btn-b"
              data-testid="km-add-btn"
              onClick={() => setShowAdd(true)}
            >
              Tambah Kempen
            </button>
          ) : null}
        </div>
      </div>

      {filtered.length ? (
        <div className="km-grid">
          {filtered.map((campaign) => (
            <CampaignCard
              key={campaign._id}
              campaign={campaign}
              history={history}
              leads={monthLeads}
              month={month}
              year={year}
              isCurrentMonth={isCurrentMonth}
              today={today}
              canEdit={isManager}
              onEdit={() => {
                const record = campaigns.find((c) => c._id === campaign._id)
                if (record) setEditing({ id: campaign._id, campaign: record })
              }}
            />
          ))}
        </div>
      ) : (
        <div className="card empty">
          <div className="empty-t">Tiada kempen ditemui</div>
          <div className="empty-s">Tambah kempen pertama anda dengan butang di atas</div>
        </div>
      )}

      {showAdd && isManager ? (
        <CampaignFormModal
          mode="add"
          campaigns={campaigns}
          packages={packages}
          busy={busy}
          error={error}
          onClose={() => {
            setShowAdd(false)
            setError(null)
          }}
          onSubmit={async (data) => {
            setBusy(true)
            setError(null)
            try {
              // Matches legacy `saveCampaign` (`public/index.html:3595`): a new
              // campaign stamps `createdAt` at write time; an edit never rewrites it.
              const payload: CampaignInput = { ...data, createdAt: new Date().toISOString() }
              await addCampaign(firebase.db, payload)
              setShowAdd(false)
              setToast('Kempen disimpan.')
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Ralat tidak diketahui.')
            } finally {
              setBusy(false)
            }
          }}
        />
      ) : null}

      {editing && isManager ? (
        <CampaignFormModal
          mode="edit"
          id={editing.id}
          campaign={editing.campaign}
          campaigns={campaigns}
          packages={packages}
          busy={busy}
          error={error}
          canDelete={isSuper}
          onClose={() => {
            setEditing(null)
            setError(null)
          }}
          onSubmit={async (data) => {
            setBusy(true)
            setError(null)
            try {
              await updateCampaign(firebase.db, editing.id, data)
              setEditing(null)
              setToast('Kempen disimpan.')
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Ralat tidak diketahui.')
            } finally {
              setBusy(false)
            }
          }}
          onDelete={() => {
            setConfirmDelete(editing.campaign)
            setEditing(null)
          }}
        />
      ) : null}

      {confirmDelete && isSuper ? (
        <ConfirmModal
          title="Padam Kempen"
          body={
            <>
              Kempen <b>{String(confirmDelete.name ?? '')}</b> akan dipadam kekal.
            </>
          }
          okLabel="Padam kempen"
          busy={busy}
          error={error}
          onConfirm={handleDelete}
          onCancel={() => {
            setConfirmDelete(null)
            setError(null)
          }}
        />
      ) : null}

      {toast ? (
        <div className="km-toast" role="status" data-testid="km-toast">
          {toast}
        </div>
      ) : null}
    </div>
  )
}

function CampaignCard({
  campaign,
  history,
  leads,
  month,
  year,
  isCurrentMonth,
  today,
  canEdit,
  onEdit,
}: {
  campaign: CanonicalCampaign
  history: readonly CampaignHistoryLike[]
  leads: readonly CampaignLeadLike[]
  month: number
  year: number
  isCurrentMonth: boolean
  today: string
  canEdit: boolean
  onEdit: () => void
}) {
  const active = campAktif(campaign, today)
  const spend = campSpendFor(campaign, history, month, year, isCurrentMonth)
  const campaignLeads = leads.filter(
    (lead) => normalizeCampaignName(lead.campaign) === normalizeCampaignName(campaign.name),
  )
  const closedLeads = campaignLeads.filter((lead) => lead.status === 'Closed')
  const sales = closedLeads.reduce((sum, lead) => sum + toNumber(lead.value), 0)
  const cpl = campaignLeads.length ? Math.round(spend / campaignLeads.length) : null
  const roas = spend > 0 ? Math.round((sales / spend) * 10) / 10 : null
  const period = `${String(campaign.dateStart ?? '—')} → ${String(campaign.dateEnd ?? 'berterusan')}`

  return (
    <div className="card pad km-card" data-testid={`km-card-${campaign._id}`}>
      {canEdit ? (
        <button
          type="button"
          className="pk-edit"
          title="Kemaskini kempen"
          aria-label={`Kemaskini ${String(campaign.name ?? '')}`}
          onClick={onEdit}
        >
          ✎
        </button>
      ) : null}
      <div className="km-card-top">
        <div className="kpi-ic km-ic">📣</div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="km-name">{String(campaign.name ?? '')}</div>
          <div className="km-period">{String(campaign.platform || 'Meta Ads')} · {period}</div>
        </div>
        <div className={`km-state${active ? ' active' : ' ended'}`}>
          <span className="dot" />
          {active ? 'Aktif' : 'Tamat'}
        </div>
      </div>
      <div className="km-stats">
        <div className="km-stat">
          <div className="km-sl">Spend sebenar</div>
          <div className="km-sv" data-testid={`km-${campaign._id}-spend`}>{formatRM(spend)}</div>
        </div>
        <div className="km-stat">
          <div className="km-sl">Leads</div>
          <div className="km-sv">{campaignLeads.length}</div>
        </div>
        <div className="km-stat">
          <div className="km-sl">Close</div>
          <div className="km-sv">{closedLeads.length}</div>
        </div>
        <div className="km-stat">
          <div className="km-sl">CPL</div>
          <div className="km-sv">{cpl !== null ? formatRM(cpl) : '—'}</div>
        </div>
        <div className="km-stat">
          <div className="km-sl">ROAS</div>
          <div className="km-sv" style={{ color: roas !== null && roas >= 4 ? '#16a34a' : '#b45309' }}>
            {roas !== null ? `${roas}×` : '—'}
          </div>
        </div>
      </div>
    </div>
  )
}

interface CampaignFormData {
  name: string
  platform: string
  budget: number
  spend: number
  dateStart: string
  dateEnd: string
  pakejLink: string
  [field: string]: unknown
}

function CampaignFormModal({
  mode,
  id,
  campaign,
  campaigns,
  packages,
  busy,
  error,
  canDelete,
  onClose,
  onSubmit,
  onDelete,
}: {
  mode: 'add' | 'edit'
  id?: string
  campaign?: CampaignRecord
  campaigns: readonly CampaignRecord[]
  packages: readonly { _id: string; name?: unknown }[]
  busy: boolean
  error: string | null
  canDelete?: boolean
  onClose: () => void
  onSubmit: (data: CampaignFormData) => void
  onDelete?: () => void
}) {
  const [name, setName] = useState(String(campaign?.name ?? ''))
  const [platform, setPlatform] = useState(String(campaign?.platform ?? 'Meta Ads'))
  const [budget, setBudget] = useState(String(campaign?.budget ?? ''))
  const [spend, setSpend] = useState(String(campaign?.spend ?? ''))
  const [dateStart, setDateStart] = useState(String(campaign?.dateStart ?? ''))
  const [dateEnd, setDateEnd] = useState(String(campaign?.dateEnd ?? ''))
  const [pakejLink, setPakejLink] = useState(String(campaign?.pakejLink ?? ''))
  const [localError, setLocalError] = useState<string | null>(null)

  const packageNames = useMemo(
    () => Array.from(new Set(packages.map((p) => String(p.name ?? '')).filter(Boolean))),
    [packages],
  )

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    const trimmedName = name.trim()
    if (!trimmedName) {
      setLocalError('Nama kempen wajib.')
      return
    }
    const clash = canonicalCampaigns(campaigns).find(
      (c) => normalizeCampaignName(c.name) === normalizeCampaignName(trimmedName) && c._id !== id,
    )
    if (clash) {
      setLocalError('Kempen ini sudah wujud. Kemaskini rekod sedia ada supaya tiada duplikat.')
      return
    }
    setLocalError(null)
    onSubmit({
      name: trimmedName,
      platform,
      budget: parseFloat(budget) || 0,
      spend: parseFloat(spend) || 0,
      dateStart: dateStart.trim(),
      dateEnd: dateEnd.trim(),
      pakejLink,
    })
  }

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-title">{mode === 'add' ? 'Tambah Kempen' : 'Kemaskini Kempen'}</div>
        <form className="km-form" data-testid="km-form" onSubmit={handleSubmit}>
          <div className="f-row">
            <label className="f-lb" htmlFor="km-name">Nama kempen</label>
            <input className="f-in" id="km-name" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="f-grid">
            <div className="f-row">
              <label className="f-lb" htmlFor="km-plt">Platform</label>
              <select className="f-in" id="km-plt" value={platform} onChange={(e) => setPlatform(e.target.value)}>
                <option value="Meta Ads">Meta Ads</option>
                <option value="TikTok">TikTok</option>
                <option value="Google">Google</option>
                <option value="WhatsApp">WhatsApp</option>
              </select>
            </div>
            <div className="f-row">
              <label className="f-lb" htmlFor="km-pakej">Pakej berkaitan</label>
              <select className="f-in" id="km-pakej" value={pakejLink} onChange={(e) => setPakejLink(e.target.value)}>
                <option value="">— Tiada —</option>
                {packageNames.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="f-grid">
            <div className="f-row">
              <label className="f-lb" htmlFor="km-budget">Budget (RM)</label>
              <input className="f-in" id="km-budget" type="number" min={0} value={budget} onChange={(e) => setBudget(e.target.value)} />
            </div>
            <div className="f-row">
              <label className="f-lb" htmlFor="km-spend">Spend sebenar (RM)</label>
              <input className="f-in" id="km-spend" type="number" min={0} value={spend} onChange={(e) => setSpend(e.target.value)} />
            </div>
          </div>
          <div className="f-grid">
            <div className="f-row">
              <label className="f-lb" htmlFor="km-ds">Tarikh mula</label>
              <input className="f-in" id="km-ds" type="date" value={dateStart} onChange={(e) => setDateStart(e.target.value)} />
            </div>
            <div className="f-row">
              <label className="f-lb" htmlFor="km-de">Tarikh tamat</label>
              <input className="f-in" id="km-de" type="date" value={dateEnd} onChange={(e) => setDateEnd(e.target.value)} />
            </div>
          </div>
          {(localError || error) ? (
            <div className="lead-form-error" role="alert">{localError || error}</div>
          ) : null}
          <div className="km-form-ft">
            <button type="button" className="btn-ghost" onClick={onClose} disabled={busy}>Batal</button>
            {canDelete && onDelete ? (
              <button
                type="button"
                className="btn-danger"
                data-testid="km-form-delete"
                onClick={onDelete}
                disabled={busy}
              >
                Padam
              </button>
            ) : null}
            <button type="submit" className="btn-b" disabled={busy} data-testid="km-form-save">
              {busy ? 'Menyimpan...' : 'Simpan'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

function ConfirmModal({
  title,
  body,
  okLabel,
  busy,
  error,
  onConfirm,
  onCancel,
}: {
  title: string
  body: React.ReactNode
  okLabel: string
  busy: boolean
  error: string | null
  onConfirm: () => void
  onCancel: () => void
}) {
  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" onClick={onCancel}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-title">{title}</div>
        <div className="km-confirm-body">{body}</div>
        {error ? <div className="lead-form-error" role="alert">{error}</div> : null}
        <div className="km-form-ft">
          <button type="button" className="btn-ghost" onClick={onCancel} disabled={busy}>Batal</button>
          <button type="button" className="btn-danger" onClick={onConfirm} disabled={busy} data-testid="km-confirm-ok">
            {busy ? 'Memadam...' : okLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
