import { createFileRoute, useNavigate, type SearchSchemaInput } from '@tanstack/react-router'
import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '../../lib/auth/auth-context'
import { useCollection } from '../../lib/hooks/use-collection'
import { subscribeToLeads, type LeadRecord } from '../../lib/db/leads'
import {
  subscribeToCampaigns,
  subscribeToCampaignHistory,
  type CampaignHistoryRecord,
} from '../../lib/db/campaigns'
import { subscribeToPackages, type PackageRecord } from '../../lib/db/packages'
import { canonicalCampaigns, type CanonicalCampaign } from '../../lib/domain/campaign-dedup'
import { getMalaysiaToday } from '../../lib/domain/date'
import { toNumber } from '../../lib/domain/numeric'
import {
  MY_MONTHS,
  buildMonthlyCsv,
  buildMonthlyPdfHtml,
  closedMonthLeads,
  createdMonthLeads,
  last12ReportMonths,
  leadsByCampaign,
  reportMonthAggregate,
  salesByPackage,
  type ReportLead,
  type ReportMonth,
} from '../../lib/domain/monthly-report'

export interface LaporanSearch {
  month: string
  q: string
}

const DEFAULT_SEARCH: LaporanSearch = { month: '', q: '' }

export const Route = createFileRoute('/_authenticated/laporan')({
  validateSearch: (search: Partial<LaporanSearch> & SearchSchemaInput): LaporanSearch => ({
    month: typeof search.month === 'string' && search.month ? search.month : DEFAULT_SEARCH.month,
    q: typeof search.q === 'string' ? search.q : DEFAULT_SEARCH.q,
  }),
  component: LaporanRoute,
})

const PK_COLORS = ['#7c3aed', '#d97706', '#2563eb', '#0e7490', '#16a34a', '#be185d']
const TAG_LABELS = ['FB', 'TT', 'GG', 'WA', '—']
const TAG_BG: Array<[string, string]> = [
  ['#e8f0ff', '#2563eb'],
  ['#f0e9ff', '#7c3aed'],
  ['#e7f6ec', '#16a34a'],
  ['#fdf0e0', '#d97706'],
  ['#f2f5fb', '#4a5568'],
]

function LaporanRoute() {
  const auth = useAuth()
  const { firebase } = Route.useRouteContext()
  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })

  const leads = useCollection<LeadRecord>(firebase.db, subscribeToLeads)
  const campaigns = useCollection(firebase.db, subscribeToCampaigns)
  const history = useCollection<CampaignHistoryRecord>(firebase.db, subscribeToCampaignHistory)
  const packages = useCollection<PackageRecord>(firebase.db, subscribeToPackages)

  const user = auth.status === 'authenticated' ? auth.user : null

  const canonical = useMemo<CanonicalCampaign[]>(() => canonicalCampaigns(campaigns), [campaigns])

  const now = new Date()
  const today = getMalaysiaToday(now)
  const [currentYear, currentMonth1based] = today.split('-').map(Number)
  const currentMonth = currentMonth1based - 1

  const months = useMemo(
    () => last12ReportMonths(leads, history, canonical, user, now),
    [leads, history, canonical, user],
  )

  const selectedKey = search.month || (months[months.length - 1]?.year + '-' + months[months.length - 1]?.month)
  const rec: ReportMonth = useMemo(() => {
    const found = months.find((m) => m.year + '-' + m.month === selectedKey)
    if (found) return found
    return reportMonthAggregate(leads, history, canonical, currentMonth, currentYear, true, user)
  }, [months, selectedKey, leads, history, canonical, currentMonth, currentYear, user])

  const reportLeads = leads as readonly ReportLead[]

  const closedLeads = useMemo(
    () => closedMonthLeads(reportLeads, rec.month, rec.year, user),
    [reportLeads, rec.month, rec.year, user],
  )
  const monthLeads = useMemo(
    () => createdMonthLeads(reportLeads, rec.month, rec.year, user),
    [reportLeads, rec.month, rec.year, user],
  )

  const pk = useMemo(() => salesByPackage(closedLeads, packages), [closedLeads, packages])
  const byCamp = useMemo(() => leadsByCampaign(monthLeads), [monthLeads])

  // Closed-leads-only sales-by-package map (no pre-seed from `packages`),
  // shared by the CSV and PDF exporters — matches legacy `muatTurunExcel`
  // line 3781 and `janaPDF` line 3811, which both start `pk = {}` and add
  // closed leads' values only (zero-sale known packages never appear).
  const pkClosed = useMemo(() => {
    const m = new Map<string, number>()
    for (const lead of closedLeads) {
      const key = String(lead.pakej ?? '')
      m.set(key, (m.get(key) ?? 0) + toNumber(lead.value))
    }
    return m
  }, [closedLeads])

  const enam = useMemo(() => {
    const idx = months.findIndex((m) => m.year + '-' + m.month === selectedKey)
    if (idx < 0) return months.slice(-6)
    return months.slice(Math.max(0, idx - 5), idx + 1)
  }, [months, selectedKey])

  // Search filter on the 6-month comparison table — matches legacy `S.q`
  // (`public/index.html:2369-2370`): rows whose label contains the query
  // (case-insensitive) are shown; the rest are hidden.
  const q = search.q.trim().toLowerCase()
  const enamFiltered = enam.filter((x) => !q || x.label.toLowerCase().includes(q))

  const julat = enam.length ? enam[0].label.split(' ')[0] + ' – ' + enam[enam.length - 1].label : ''

  const [menuOpen, setMenuOpen] = useState(false)
  const [toast, setToast] = useState<string | null>(null)

  useEffect(() => {
    if (!toast) return
    const id = setTimeout(() => setToast(null), 3000)
    return () => clearTimeout(id)
  }, [toast])

  function updateSearch(patch: Partial<LaporanSearch>) {
    navigate({ replace: true, search: (prev) => ({ ...prev, ...patch }) })
  }

  function handleDownloadCsv() {
    // The CSV's Jualan Ikut Pakej block is built from closed leads only —
    // matching legacy `muatTurunExcel` (`public/index.html:3781`), which
    // starts a fresh `pk = {}` and adds closed leads' values. It does *not*
    // pre-seed from `allPkgs`, so zero-sale packages never appear in the
    // CSV (unlike the on-screen breakdown, which does show known packages
    // at zero).
    const csv = buildMonthlyCsv(rec, pkClosed, byCamp.by, enam)
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'Laporan-Juara-' + rec.year + '-' + (rec.month + 1) + '.csv'
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    setTimeout(() => URL.revokeObjectURL(url), 4000)
    setToast('Fail Excel (CSV) dimuat turun')
  }

  function handleDownloadPdf() {
    // Matches legacy `janaPDF` (`public/index.html:3808-3844`): open a
    // pop-up, write a printable HTML document, then trigger `print()` so
    // the user picks "Save as PDF" from the browser's print dialog. No
    // client-side PDF library is introduced — the export path stays the
    // same as today's.
    const w = window.open('', '_blank', 'width=900,height=1000')
    if (!w) {
      setToast('Sila benarkan pop-up untuk jana PDF')
      return
    }
    const html = buildMonthlyPdfHtml(rec, pkClosed, enam, user?.name ?? '')
    w.document.write(html)
    w.document.close()
    setTimeout(() => {
      w.focus()
      w.print()
    }, 350)
    setToast('Laporan PDF dijana — sila pilih "Save as PDF"')
  }

  return (
    <div className="wrap18 laporan-screen" data-testid="laporan-screen">
      <div className="lp-bar">
        <div
          className="lp-sel"
          data-testid="lp-month-select"
          onClick={() => setMenuOpen((open) => !open)}
        >
          <span>{MY_MONTHS[rec.month]} {rec.year}</span>
          <span className="lp-chev" aria-hidden>▾</span>
          {menuOpen ? (
            <div
              className="lp-menu open"
              data-testid="lp-menu"
              onClick={(e) => e.stopPropagation()}
            >
              {months
                .slice()
                .reverse()
                .map((m) => {
                  const key = m.year + '-' + m.month
                  const on = key === selectedKey
                  return (
                    <div
                      key={key}
                      className={on ? 'on' : ''}
                      data-testid={`lp-month-${key}`}
                      onClick={() => {
                        setMenuOpen(false)
                        updateSearch({ month: key })
                      }}
                    >
                      {MY_MONTHS[m.month]} {m.year}
                    </div>
                  )
                })}
            </div>
          ) : null}
        </div>
        <div style={{ flex: 1 }} />
        <button
          type="button"
          className="btn-o"
          data-testid="lp-download-csv"
          onClick={handleDownloadCsv}
        >
          Muat Turun Excel
        </button>
        <button
          type="button"
          className="btn-b"
          data-testid="lp-download-pdf"
          onClick={handleDownloadPdf}
        >
          Jana Laporan PDF
        </button>
      </div>

      <div className="lp-grid">
        <div className="lp-dark" data-testid="lp-summary">
          <div className="lp-dlb">Ringkasan {MY_MONTHS[rec.month]} {rec.year}</div>
          <div className="lp-dgrid">
            <div>
              <div className="lp-dv" data-testid="lp-sales">{bigRM(rec.sales)}</div>
              <div className="lp-dl">Jualan</div>
            </div>
            <div>
              <div className="lp-dv" data-testid="lp-pax">{rec.pax}</div>
              <div className="lp-dl">Pax</div>
            </div>
            <div>
              <div className="lp-dv" data-testid="lp-leads">{rec.leads}</div>
              <div className="lp-dl">Leads</div>
            </div>
            <div>
              <div className="lp-dv" style={{ color: '#4ade80' }} data-testid="lp-roas">
                {rec.roas !== null ? rec.roas + '×' : '—'}
              </div>
              <div className="lp-dl">ROAS</div>
            </div>
          </div>
        </div>

        <div className="card pad">
          <div className="lp-ct">Jualan Ikut Pakej</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 15, marginTop: 18 }}>
            {pk.topKeys.length ? (
              pk.topKeys.map((k, i) => {
                const v = pk.by.get(k) ?? 0
                const color = PK_COLORS[i % PK_COLORS.length]
                return (
                  <div key={k}>
                    <div className="tm-brow">
                      <span className="tm-blb" style={{ color, fontWeight: 700 }}>{k}</span>
                      <span className="tm-bval">{fmtK(v)}</span>
                    </div>
                    <div className="mini-bar">
                      <div style={{ width: `${Math.round((v / pk.max) * 100)}%`, background: color }} />
                    </div>
                  </div>
                )
              })
            ) : (
              <div className="empty-s">Tiada jualan bulan ini.</div>
            )}
          </div>
        </div>

        <div className="card pad">
          <div className="lp-ct">Lead Ikut Kempen</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16, marginTop: 18 }}>
            {byCamp.topKeys.length ? (
              byCamp.topKeys.map((k, i) => {
                const count = byCamp.by.get(k) ?? 0
                const pct = byCamp.total ? Math.round((count / byCamp.total) * 100) : 0
                const [bg, fg] = TAG_BG[i % TAG_BG.length]
                return (
                  <div key={k} style={{ display: 'flex', alignItems: 'center', gap: 13 }}>
                    <div className="sr-tag" style={{ background: bg, color: fg }}>{TAG_LABELS[i % TAG_LABELS.length]}</div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="sr-lb">{k}</div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div className="sr-ct">{count}</div>
                      <div className="sr-sh">{pct}%</div>
                    </div>
                  </div>
                )
              })
            ) : (
              <div className="empty-s">Tiada lead bulan ini.</div>
            )}
          </div>
        </div>
      </div>

      <div className="card">
        <div className="pad" style={{ paddingBottom: 4 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
            <div>
              <div className="ct">Perbandingan 6 Bulan</div>
              <div className="cs">{julat}</div>
            </div>
            <input
              type="search"
              className="leads-search"
              data-testid="lp-search"
              placeholder="Cari bulan…"
              value={search.q}
              onChange={(e) => updateSearch({ q: e.target.value })}
            />
          </div>
        </div>
        {enamFiltered.length ? (
          <div className="tblwrap">
            <table className="tbl" data-testid="lp-comparison-table">
              <thead>
                <tr>
                  <th>Bulan</th>
                  <th className="r">Leads</th>
                  <th className="r">Close</th>
                  <th className="r">Pax</th>
                  <th className="r">Jualan</th>
                  <th className="r">CPL</th>
                  <th className="r">ROAS</th>
                </tr>
              </thead>
              <tbody>
                {enamFiltered.map((x) => {
                  const on = x.year + '-' + x.month === selectedKey
                  return (
                    <tr
                      key={x.year + '-' + x.month}
                      style={on ? { background: '#f7f9fd' } : undefined}
                      data-testid={`lp-row-${x.year}-${x.month}`}
                    >
                      <td style={{ fontWeight: on ? 800 : 700, color: on ? '#0f172a' : '#3c4a66' }}>
                        {x.label.split(' ')[0]}
                      </td>
                      <td className="r">{x.leads}</td>
                      <td className="r">{x.closed}</td>
                      <td className="r">{x.pax}</td>
                      <td className="r" style={{ fontWeight: 800 }}>{fmtK(x.sales)}</td>
                      <td className="r">{x.cpl !== null ? 'RM ' + x.cpl : '—'}</td>
                      <td className="r" style={{ fontWeight: 700, color: x.roas !== null && x.roas >= 6 ? '#16a34a' : '#3c4a66' }}>
                        {x.roas !== null ? x.roas + '×' : '—'}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty">
            <div className="empty-t">Tiada bulan sepadan</div>
            <div className="empty-s">Kosongkan carian untuk lihat semua bulan</div>
          </div>
        )}
      </div>

      {toast ? (
        <div className="lp-toast" data-testid="lp-toast">{toast}</div>
      ) : null}
    </div>
  )
}

/** Matches legacy `nf` (`public/index.html:1403`): whole-number thousands grouping in `en-MY`. */
function nf(n: number): string {
  return Math.round(Number(n) || 0).toLocaleString('en-MY')
}

/** Matches legacy `trimZero` (`public/index.html:1405`). */
function trimZero(s: string): string {
  return s.indexOf('.') < 0 ? s : s.replace(/0+$/, '').replace(/\.$/, '')
}

/** Matches legacy `fmtK` (`public/index.html:1406`): compact RM, `k` from 10k and `j` from 1M. */
function fmtK(n: number): string {
  n = Number(n) || 0
  if (Math.abs(n) >= 1e6) return 'RM ' + trimZero((n / 1e6).toFixed(2)) + 'j'
  if (Math.abs(n) >= 10000) return 'RM ' + Math.round(n / 1000) + 'k'
  return 'RM ' + nf(n)
}

/** Matches legacy `bigRM` (`public/index.html:1407`): the KPI's big sales figure. */
function bigRM(n: number): string {
  n = Number(n) || 0
  if (n >= 1e6) return 'RM ' + trimZero((n / 1e6).toFixed(2)) + 'j'
  return 'RM ' + nf(n)
}
