import { createFileRoute, useNavigate, type SearchSchemaInput } from '@tanstack/react-router'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useAuth } from '../../lib/auth/auth-context'
import { useCollection } from '../../lib/hooks/use-collection'
import { subscribeToLeads } from '../../lib/db/leads'
import { subscribeToUsers, type UserRecord } from '../../lib/db/users'
import { subscribeToCampaigns, subscribeToCampaignHistory } from '../../lib/db/campaigns'
import { subscribeToTargets, type ConfigInput } from '../../lib/db/config'
import { canonicalCampaigns } from '../../lib/domain/campaign-dedup'
import { activeAgentNames, titleCaseName } from '../../lib/domain/agents'
import { getMalaysiaToday, toInstant, type FirestoreDateInput } from '../../lib/domain/date'
import {
  DASHBOARD_PRESETS,
  dashboardTrendBuckets,
  instantWithinDashboardRange,
  isDashboardPreset,
  previousDashboardRange,
  resolveDashboardRange,
  type DashboardPreset,
  type DashboardRange,
} from '../../lib/domain/dashboard-range'
import {
  aggregateDashboardRange,
  closedLeadsInDashboardRange,
  leadsInDashboardRange,
  percentGrowth,
  topAgentsByDashboardRange,
  zoneRollup,
} from '../../lib/domain/dashboard-metrics'
import { LEAD_STATUSES, type LeadStatus } from '../../lib/domain/lead-status'
import type { VisibilityUser } from '../../lib/domain/visibility'

export interface DashboardSearch {
  preset: DashboardPreset
  start: string
  end: string
}

const DEFAULT_SEARCH: DashboardSearch = { preset: 'month', start: '', end: '' }

export const Route = createFileRoute('/_authenticated/')({
  validateSearch: (search: Partial<DashboardSearch> & SearchSchemaInput): DashboardSearch => ({
    preset: isDashboardPreset(search.preset) ? search.preset : DEFAULT_SEARCH.preset,
    start: typeof search.start === 'string' ? search.start : '',
    end: typeof search.end === 'string' ? search.end : '',
  }),
  component: DashboardRoute,
})

const C = {
  blue: '#2563eb',
  green: '#16a34a',
  red: '#dc2626',
  amber: '#d97706',
  purple: '#7c3aed',
}

const AV = ['#2563eb', '#7c3aed', '#d97706', '#0e7490', '#16a34a', '#be185d', '#1d4ed8']
const MON = ['Jan', 'Feb', 'Mac', 'Apr', 'Mei', 'Jun', 'Jul', 'Ogos', 'Sep', 'Okt', 'Nov', 'Dis']

/** Matches the legacy dashboard's dot colors per status (`PILL[status].dot`, `public/index.html:1450-1458`) — the same map the pipeline screen uses. */
const STATUS_DOT_COLOR: Record<LeadStatus, string> = {
  New: '#2563eb',
  Contacted: '#7c3aed',
  Quoted: '#d97706',
  'Follow Up': '#0e7490',
  Appointed: '#be185d',
  Closed: '#16a34a',
  Lost: '#dc2626',
}

const TARGET_DEFAULTS = { pax: 101, leads: 2040, sales: 500000, spend: 11700 }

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

/** Matches legacy `fmtRM` (`public/index.html:1404`). */
function fmtRM(n: number): string {
  return 'RM ' + nf(n)
}

/** Matches legacy `bigRM` (`public/index.html:1407`): the KPI's big sales figure, with a smaller `j` suffix at millions. */
function bigRM(n: number): ReactNode {
  n = Number(n) || 0
  if (n >= 1e6) {
    return (
      <>
        RM {trimZero((n / 1e6).toFixed(2))}
        <span className="j">j</span>
      </>
    )
  }
  return <>RM {nf(n)}</>
}

/** Matches legacy `relTime` (`public/index.html:1409-1420`). */
function relTime(iso: unknown): string {
  if (!iso) return '—'
  const s = Math.max(0, (Date.now() - new Date(String(iso)).getTime()) / 1000)
  if (isNaN(s)) return '—'
  if (s < 60) return 'Baru sahaja'
  if (s < 3600) return Math.floor(s / 60) + ' minit lalu'
  if (s < 86400) return Math.floor(s / 3600) + ' jam lalu'
  if (s < 86400 * 2) return 'Semalam'
  if (s < 86400 * 30) return Math.floor(s / 86400) + ' hari lalu'
  if (s < 86400 * 365) return Math.max(1, Math.round(s / (86400 * 30))) + ' bulan lalu'
  const d = new Date(String(iso))
  return d.getDate() + ' ' + MON[d.getMonth()] + ' ' + d.getFullYear()
}

/** Matches legacy `pct` (`public/index.html:1422`): share of `b` as a whole percent, clamped to 100. */
function pct(a: number, b: number): number {
  return b > 0 ? Math.min(100, Math.round((a / b) * 100)) : 0
}

/** Matches legacy `initial` (`public/index.html:1421`). */
function initial(name: string): string {
  return (String(name || '?').trim()[0] || '?').toUpperCase()
}

/** The activity-feed tag classification — matches legacy's inline `tagOf` (`public/index.html:1995`). */
function activityTag(act: string): { label: string; bg: string; fg: string } {
  if (/dicipta|baru/i.test(act)) return { label: 'NEW', bg: '#e8f0ff', fg: C.blue }
  if (/Closed/i.test(act)) return { label: 'RM', bg: '#e7f6ec', fg: C.green }
  if (/Recycle|padam/i.test(act)) return { label: 'DEL', bg: '#fdeaea', fg: C.red }
  if (/WhatsApp|WA/i.test(act)) return { label: 'WA', bg: '#e7f6ec', fg: C.green }
  return { label: 'EDIT', bg: '#fdf0e0', fg: C.amber }
}

function DashboardRoute() {
  const auth = useAuth()
  const { firebase } = Route.useRouteContext()
  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })

  const leads = useCollection(firebase.db, subscribeToLeads)
  const users = useCollection(firebase.db, subscribeToUsers)
  const campaigns = useCollection(firebase.db, subscribeToCampaigns)
  const history = useCollection(firebase.db, subscribeToCampaignHistory)

  const [targets, setTargets] = useState<ConfigInput | null>(null)
  useEffect(() => subscribeToTargets(firebase.db, setTargets), [firebase.db])

  const user: VisibilityUser | null = auth.status === 'authenticated' ? auth.user : null
  const agentNames = useMemo(() => activeAgentNames(users), [users])
  const usersByName = useMemo(
    () => new Map(users.map((u) => [String(u.name ?? '').trim(), u])),
    [users],
  )
  const canonical = useMemo(() => canonicalCampaigns(campaigns), [campaigns])

  const now = new Date()
  const today = getMalaysiaToday(now)
  const range = resolveDashboardRange(
    { preset: search.preset, start: search.start, end: search.end },
    now,
  )
  const compareRange = previousDashboardRange(range)

  const current = useMemo(
    () => aggregateDashboardRange(leads, user, range, history, canonical, today),
    [leads, user, range, history, canonical, today],
  )
  const previous = useMemo(
    () => aggregateDashboardRange(leads, user, compareRange, history, canonical, today),
    [leads, user, compareRange, history, canonical, today],
  )
  const growthLeads = percentGrowth(current.leads, previous.leads)
  const growthClosed = percentGrowth(current.closed, previous.closed)

  const zone = useMemo(() => zoneRollup(leads, user, range), [leads, user, range])
  const leaderboard = useMemo(
    () => topAgentsByDashboardRange(leads, agentNames, user, range, 5),
    [leads, agentNames, user, range],
  )
  const rangeLeads = useMemo(() => leadsInDashboardRange(leads, user, range), [leads, user, range])

  const trend = useMemo(() => dashboardTrendBuckets(range), [range])
  const trendPoints = useMemo(
    () =>
      trend.points.map((point) => ({
        label: point.label,
        leads: leadsInDashboardRange(leads, user, point).length,
        closed: closedLeadsInDashboardRange(leads, user, point).length,
      })),
    [trend, leads, user],
  )

  const statusCounts = useMemo(() => {
    const counts: Partial<Record<LeadStatus, number>> = {}
    for (const status of LEAD_STATUSES) {
      counts[status] = rangeLeads.filter((lead) => lead.status === status).length
    }
    return counts
  }, [rangeLeads])

  const activities = useMemo(() => {
    const all: Array<{ t: string; act: string; by: string; name: string }> = []
    // Matches legacy exactly: activity is built from `allLeads` (non-trashed),
    // not role-scoped `visLeads()` (`public/index.html:1993`) — preserved as-is.
    for (const lead of leads) {
      if (lead.deleted === true) continue
      const log = Array.isArray(lead.activityLog)
        ? (lead.activityLog as Array<{ t?: unknown; act?: unknown; by?: unknown }>)
        : []
      for (const entry of log) {
        const instant = toInstant(entry.t as FirestoreDateInput)
        if (!instantWithinDashboardRange(instant, range)) continue
        all.push({
          t: String(entry.t ?? ''),
          act: String(entry.act ?? ''),
          by: String(entry.by ?? ''),
          name: String(lead.name ?? ''),
        })
      }
    }
    return all
      .sort((a, b) => new Date(b.t).getTime() - new Date(a.t).getTime())
      .slice(0, 5)
  }, [leads, range])

  const target = useMemo(() => {
    const merged = { ...TARGET_DEFAULTS, ...(targets ?? {}) }
    return {
      pax: parseInt(String(merged.pax), 10) || 0,
      leads: parseInt(String(merged.leads), 10) || 0,
      sales: parseFloat(String(merged.sales)) || 0,
      spend: parseFloat(String(merged.spend)) || 0,
    }
  }, [targets])

  function updateSearch(patch: Partial<DashboardSearch>) {
    navigate({ replace: true, search: (prev) => ({ ...prev, ...patch }) })
  }

  return (
    <div className="wrap dashboard-screen" data-testid="dashboard-screen">
      <DashboardFilter
        preset={search.preset}
        range={range}
        spendAvailable={current.spendInfo.available}
        onPreset={(preset) => updateSearch({ preset })}
        onStart={(start) => updateSearch({ preset: 'custom', start })}
        onEnd={(end) => updateSearch({ preset: 'custom', end })}
      />

      <div className="kpis">
        <div className="card pad" data-testid="kpi-leads">
          <div className="kpi-hd">
            <div className="kpi-ic" style={{ background: '#e8f0ff' }}>
              <IconUsers color={C.blue} />
            </div>
            <div className="kpi-lb">Jumlah Leads</div>
          </div>
          <div className="kpi-row">
            <div className="kpi-big" data-testid="kpi-leads-value">
              {current.leads}
            </div>
            <GrowthBadge value={growthLeads} />
          </div>
          <div className="kpi-sub">Lead masuk · {range.label}</div>
        </div>

        <div className="card pad" data-testid="kpi-closed">
          <div className="kpi-hd">
            <div className="kpi-ic" style={{ background: '#e7f6ec' }}>
              <IconCheck color={C.green} />
            </div>
            <div className="kpi-lb">Berjaya Close</div>
          </div>
          <div className="kpi-row">
            <div className="kpi-big" data-testid="kpi-closed-value">
              {current.closed}
            </div>
            <GrowthBadge value={growthClosed} />
          </div>
          <div className="kpi-sub">{current.closed} lead berjaya close dalam tempoh</div>
        </div>

        <div className="card pad" data-testid="kpi-sales">
          <div className="kpi-hd">
            <div className="kpi-ic" style={{ background: '#f0e9ff' }}>
              <IconWallet color={C.purple} />
            </div>
            <div className="kpi-lb">Jumlah Jualan</div>
          </div>
          <div className="kpi-row">
            <div className="kpi-big" data-testid="kpi-sales-value">
              {bigRM(current.sales)}
            </div>
          </div>
          <div className="kpi-sub">Purata {fmtRM(current.closed ? current.sales / current.closed : 0)} / close</div>
        </div>

        <div className="card pad" data-testid="kpi-spend">
          <div className="kpi-hd">
            <div className="kpi-ic" style={{ background: '#fdf0e0' }}>
              <IconArrowUpRight color={C.amber} />
            </div>
            <div className="kpi-lb">Kos Iklan, CPL &amp; ROAS</div>
          </div>
          <div className="kpi-row" style={{ gap: 18 }}>
            <div>
              <div className="kpi-mid" data-testid="kpi-spend-value">
                {current.spendInfo.available ? 'RM ' + nf(current.spend) : '—'}
              </div>
              <div className="kpi-mlb">Spend</div>
            </div>
            <div className="kpi-div" />
            <div>
              <div className="kpi-mid" data-testid="kpi-cpl-value">
                {current.cpl == null ? '—' : 'RM ' + current.cpl}
              </div>
              <div className="kpi-mlb">CPL</div>
            </div>
            <div className="kpi-div" />
            <div>
              <div className="kpi-mid" data-testid="kpi-roas-value" style={{ color: '#16a34a' }}>
                {current.roas == null ? '—' : current.roas + '×'}
              </div>
              <div className="kpi-mlb">ROAS</div>
            </div>
          </div>
          <div className="kpi-sub">{spendSub(current)}</div>
        </div>
      </div>

      <TargetsCard range={range} current={current} target={target} />

      <div className="grid2 dashboard-section-space">
        <TrendCard mode={trend.mode} range={range} points={trendPoints} />
        <StatusCard range={range} total={rangeLeads.length} counts={statusCounts} />
      </div>

      <div className="grid3 dashboard-section-space">
        <LeaderboardCard range={range} rows={leaderboard} usersByName={usersByName} agentNames={agentNames} />
        <ZoneCard range={range} zones={zone} />
        <ActivityCard range={range} activities={activities} />
      </div>
    </div>
  )
}

/** The spend KPI's sub-line — matches legacy `spendSub` (`public/index.html:1927`): the source label, plus the figure when spend is available. */
function spendSub(current: ReturnType<typeof aggregateDashboardRange>): string {
  const shown = current.spendInfo.available ? fmtK(current.spend) : '—'
  return current.spendInfo.available ? `${current.spendInfo.source} · ${shown}` : current.spendInfo.source
}

function IconUsers({ color }: { color: string }) {
  return (
    <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round">
      <circle cx="9" cy="8" r="3.4" />
      <path d="M3 20c0-3.3 2.7-5.4 6-5.4s6 2.1 6 5.4" />
      <circle cx="17.5" cy="9" r="2.6" />
      <path d="M16 14.9c3 0 5 1.9 5 5.1" />
    </svg>
  )
}

function IconCheck({ color }: { color: string }) {
  return (
    <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9" />
      <path d="M8 12.4l2.7 2.6L16 9.8" />
    </svg>
  )
}

function IconWallet({ color }: { color: string }) {
  return (
    <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round">
      <rect x="3" y="6" width="18" height="12" rx="3" />
      <circle cx="12" cy="12" r="2.6" />
    </svg>
  )
}

function IconArrowUpRight({ color }: { color: string }) {
  return (
    <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 19 20 5" />
      <path d="M14 5h6v6" />
    </svg>
  )
}

function IconCaret() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 15l7-7 7 7" />
    </svg>
  )
}

function IconTrophy() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#d97706" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M8 4h8v6a4 4 0 0 1-8 0V4z" />
      <path d="M12 14v3M9 20h6" />
    </svg>
  )
}

function GrowthBadge({ value }: { value: number }) {
  if (value < 0) {
    return (
      <div className="kpi-up kpi-dn" data-testid="growth-negative">
        <span style={{ display: 'flex', transform: 'rotate(180deg)' }}>
          <IconCaret />
        </span>
        {Math.abs(value)}%
      </div>
    )
  }
  return (
    <div className="kpi-up" data-testid="growth-positive">
      <IconCaret />
      {value}%
    </div>
  )
}

function DashboardFilter({
  preset,
  range,
  spendAvailable,
  onPreset,
  onStart,
  onEnd,
}: {
  preset: DashboardPreset
  range: DashboardRange
  spendAvailable: boolean
  onPreset: (preset: DashboardPreset) => void
  onStart: (start: string) => void
  onEnd: (end: string) => void
}) {
  return (
    <div className="dash-filter-clean" data-testid="dash-filter">
      <div className="dash-filter-row">
        <div className="dash-filter-title">Track Performance</div>
        <select
          className="dash-select"
          data-testid="dash-preset"
          value={preset}
          onChange={(e) => onPreset(e.target.value as DashboardPreset)}
        >
          {DASHBOARD_PRESETS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <div className="dash-range-pill" data-testid="dash-range-label">
          {range.label}
        </div>
      </div>
      {preset === 'custom' ? (
        <div className="dash-date-clean" data-testid="dash-date-range">
          <input type="date" data-testid="dash-start" value={range.start} onChange={(e) => onStart(e.target.value)} />
          <span className="sep">hingga</span>
          <input type="date" data-testid="dash-end" value={range.end} onChange={(e) => onEnd(e.target.value)} />
        </div>
      ) : null}
      <div className="dash-note-line">Semua KPI, trend, status, jualan agent dan zon akan berubah ikut tempoh yang dipilih.</div>
      {!spendAvailable ? (
        <div className="dash-warning" data-testid="spend-warning">
          Kos iklan, CPL dan ROAS hanya dipaparkan bila sistem ada <b>rekod spend sebenar</b> untuk tempoh tersebut. Untuk
          penapis seperti Semalam, 3 Hari, 7 Hari atau 30 Hari, sistem perlukan log spend harian mengikut tarikh. Jika tiada
          log, sistem akan paparkan &ldquo;&mdash;&rdquo; supaya tiada data anggaran.
        </div>
      ) : null}
    </div>
  )
}

function TargetsCard({
  range,
  current,
  target,
}: {
  range: DashboardRange
  current: ReturnType<typeof aggregateDashboardRange>
  target: { pax: number; leads: number; sales: number; spend: number }
}) {
  const rows = [
    {
      lb: 'Pax',
      val: current.pax,
      sas: target.pax,
      warna: C.blue,
      teks: current.pax >= target.pax ? 'Sasaran bulanan tercapai 🎉' : Math.max(0, target.pax - current.pax) + ' pax lagi ke sasaran bulanan',
      vs: current.pax + ' / ' + target.pax,
    },
    {
      lb: 'Leads',
      val: current.leads,
      sas: target.leads,
      warna: C.purple,
      teks: 'Data sebenar ' + current.leads + ' lead dalam tempoh dipilih',
      vs: current.leads + ' / ' + target.leads,
    },
    {
      lb: 'Jualan',
      val: current.sales,
      sas: target.sales,
      warna: C.green,
      teks: current.sales >= target.sales ? 'Sasaran bulanan tercapai 🎉' : fmtK(Math.max(0, target.sales - current.sales)) + ' lagi ke sasaran bulanan',
      vs: fmtK(current.sales) + ' / ' + fmtK(target.sales),
    },
    {
      lb: 'Belanja Iklan',
      val: current.spend,
      sas: target.spend,
      warna: C.amber,
      teks: !current.spendInfo.available
        ? 'Spend sebenar belum tersedia untuk tempoh ini'
        : current.spend <= target.spend
          ? 'Masih dalam bajet bulanan'
          : 'Melebihi bajet bulanan',
      vs: (current.spendInfo.available ? fmtK(current.spend) : '—') + ' / ' + fmtK(target.spend),
    },
  ]

  return (
    <div className="card pad dashboard-section-space" data-testid="targets-card">
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'baseline',
          gap: 10,
          flexWrap: 'wrap',
        }}
      >
        <div>
          <div className="ct">Prestasi Sebenar vs Sasaran Bulanan</div>
          <div className="cs">Data tempoh dipilih dibandingkan dengan sasaran bulanan tetap</div>
        </div>
        <div style={{ fontSize: 13, color: '#8a95ab', textAlign: 'right' }}>{range.label}</div>
      </div>
      {rows.map((row) => (
        <div key={row.lb} style={{ marginTop: 16 }} data-testid={`target-${row.lb}`}>
          <div className="tg-row">
            <span className="tg-lb">{row.lb}</span>
            <span className="tg-val">{row.vs}</span>
          </div>
          <div className="tg-bar">
            <div style={{ width: `${pct(row.val, row.sas)}%`, background: row.warna }} />
          </div>
          <div className="tg-sub">{row.teks}</div>
        </div>
      ))}
    </div>
  )
}

function TrendCard({
  mode,
  range,
  points,
}: {
  mode: 'Harian' | 'Bulanan'
  range: DashboardRange
  points: Array<{ label: string; leads: number; closed: number }>
}) {
  const W = 640
  const H = 250
  const PADL = 34
  const PADB = 28
  const PT = 14
  const den = Math.max(1, points.length - 1)
  const maxL = Math.max(...points.map((x) => Math.max(x.leads, x.closed)).concat([4]))
  const px = (i: number) => PADL + i * ((W - PADL - 8) / den)
  const py = (v: number) => PT + (H - PADB - PT) * (1 - v / maxL)
  const lineOf = (key: 'leads' | 'closed') =>
    points.map((x, i) => (i ? 'L' : 'M') + px(i).toFixed(1) + ' ' + py(x[key]).toFixed(1)).join(' ')
  const areaOf = (key: 'leads' | 'closed') =>
    lineOf(key) + ' L' + px(points.length - 1).toFixed(1) + ' ' + (H - PADB) + ' L' + px(0).toFixed(1) + ' ' + (H - PADB) + ' Z'
  const every = Math.max(1, Math.ceil(points.length / 8))
  const last = points[points.length - 1]

  return (
    <div className="card pad" data-testid="trend-card">
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 8,
        }}
      >
        <div>
          <div className="ct">Trend Lead &amp; Close</div>
          <div className="cs">
            {mode} · {range.label}
          </div>
        </div>
        <div
          style={{
            display: 'flex',
            gap: 16,
            fontSize: 14.5,
            fontWeight: 600,
            color: '#3c4a66',
          }}
        >
          <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <span style={{ width: 11, height: 11, borderRadius: 4, background: '#2563eb' }} />Leads
          </span>
          <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <span style={{ width: 11, height: 11, borderRadius: 4, background: '#16a34a' }} />Close
          </span>
        </div>
      </div>
      <div style={{ marginTop: 16 }}>
        <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto', display: 'block' }} data-testid="trend-chart">
          <defs>
            <linearGradient id="gL2" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#2563eb" stopOpacity=".16" />
              <stop offset="100%" stopColor="#2563eb" stopOpacity="0" />
            </linearGradient>
          </defs>
          {[0, 0.5, 1].map((f) => (
            <g key={f}>
              <line x1={PADL} y1={py(maxL * f)} x2={W - 8} y2={py(maxL * f)} stroke="#eef1f8" strokeWidth="1.5" />
              <text x={PADL - 8} y={py(maxL * f) + 4} fontSize="11.5" fill="#8a95ab" textAnchor="end">
                {Math.round(maxL * f)}
              </text>
            </g>
          ))}
          <path d={areaOf('leads')} fill="url(#gL2)" />
          <path d={lineOf('leads')} fill="none" stroke="#2563eb" strokeWidth="2.6" strokeLinejoin="round" />
          <path d={lineOf('closed')} fill="none" stroke="#16a34a" strokeWidth="2.6" strokeLinejoin="round" />
          <circle cx={px(points.length - 1)} cy={py(last.leads)} r="5" fill="#fff" stroke="#2563eb" strokeWidth="2.6" />
          {points.map((x, i) =>
            i % every === 0 || i === points.length - 1 ? (
              <text key={i} x={px(i)} y={H - 8} fontSize="11.5" fill="#8a95ab" textAnchor="middle">
                {x.label}
              </text>
            ) : null,
          )}
        </svg>
      </div>
    </div>
  )
}

function StatusCard({
  range,
  total,
  counts,
}: {
  range: DashboardRange
  total: number
  counts: Partial<Record<LeadStatus, number>>
}) {
  let acc = 0
  const segments = LEAD_STATUSES.filter((status) => (counts[status] ?? 0) > 0).map((status) => {
    const a = (acc / (total || 1)) * 360
    const b = ((acc + (counts[status] ?? 0)) / (total || 1)) * 360
    acc += counts[status] ?? 0
    return `${STATUS_DOT_COLOR[status]} ${a.toFixed(1)}deg ${b.toFixed(1)}deg`
  })

  return (
    <div className="card pad" data-testid="status-card">
      <div className="ct">Status Lead</div>
      <div className="cs">
        Pecahan {total} lead · {range.label}
      </div>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 22,
          flexWrap: 'wrap',
          marginTop: 18,
        }}
      >
        <div
          className="donut"
          style={{ background: total ? `conic-gradient(${segments.join(', ')})` : '#eef1f8' }}
          data-testid="status-donut"
        >
          <div className="donut-in">
            <div className="donut-big">{total}</div>
            <div className="donut-lb">lead</div>
          </div>
        </div>
        <div style={{ flex: 1, minWidth: 170 }}>
          {LEAD_STATUSES.map((status) => (
            <div key={status} className="st-row" style={{ padding: '5px 0' }}>
              <span className="st-dot" style={{ background: STATUS_DOT_COLOR[status] }} />
              <span className="st-lb">{status}</span>
              <span className="st-ct">{counts[status] ?? 0}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function AgentAvatar({
  name,
  usersByName,
  agentNames,
}: {
  name: string
  usersByName: Map<string, UserRecord>
  agentNames: string[]
}) {
  const photoURL = usersByName.get(name)?.photoURL
  if (typeof photoURL === 'string' && photoURL) {
    return <img className="av av38 av-img" src={photoURL} alt={name} referrerPolicy="no-referrer" />
  }
  const index = agentNames.indexOf(name)
  const color = AV[(index >= 0 ? index : 0) % AV.length]
  return (
    <div className="av av38" style={{ background: color }}>
      {initial(name)}
    </div>
  )
}

function LeaderboardCard({
  range,
  rows,
  usersByName,
  agentNames,
}: {
  range: DashboardRange
  rows: Array<{ name: string; leads: number; closed: number; pax: number; sales: number }>
  usersByName: Map<string, UserRecord>
  agentNames: string[]
}) {
  return (
    <div className="card pad" data-testid="leaderboard-card">
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <IconTrophy />
        <div className="ct">Papan Pendahulu</div>
      </div>
      <div className="cs" style={{ marginTop: 4 }}>
        {range.label}
      </div>
      <div style={{ marginTop: 14 }}>
        {rows.length ? (
          rows.map((row, i) => {
            const branch = String(usersByName.get(row.name)?.cawangan ?? '')
            return (
              <div key={row.name} className={`lb-row${i === 0 ? ' top' : ''}`} data-testid={`lb-row-${row.name}`}>
                <div className="lb-rank">{i + 1}</div>
                <AgentAvatar name={row.name} usersByName={usersByName} agentNames={agentNames} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="lb-name">{titleCaseName(row.name)}</div>
                  <div className="lb-sub">{branch || '—'}</div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div className="lb-val">{fmtK(row.sales)}</div>
                  <div className="lb-cl">{row.closed} close</div>
                </div>
              </div>
            )
          })
        ) : (
          <div className="empty-s" style={{ padding: '14px 0' }}>
            Tiada jualan dalam tempoh ini.
          </div>
        )}
      </div>
    </div>
  )
}

function ZoneCard({ range, zones }: { range: DashboardRange; zones: ReturnType<typeof zoneRollup> }) {
  const maxZone = Math.max(...zones.entries.map((entry) => entry.value), 1)
  return (
    <div className="card pad" data-testid="zone-card">
      <div className="zone2-head">
        <div>
          <div className="ct">Jualan Ikut Zon</div>
          <div className="cs">{range.label} · berdasarkan lead berstatus Close</div>
        </div>
        <div className="zone2-count">{zones.entries.length} zon</div>
      </div>
      <div className="zone2-total">{fmtK(zones.total)}</div>
      <div className="zone2-list">
        {zones.entries.map((entry) => {
          const prc = zones.total ? Math.round((entry.value / zones.total) * 100) : 0
          return (
            <div className="zone2-item" key={entry.zone} data-testid={`zone-${entry.zone}`}>
              <div className="zone2-row">
                <span className="zone2-lb">{entry.zone}</span>
                <span className="zone2-val">{fmtK(entry.value)}</span>
              </div>
              <div className="zone2-meta">
                <span>{prc}% daripada jualan</span>
                <span>{entry.value ? nf(entry.value) : 0}</span>
              </div>
              <div className="zone2-bar">
                <div style={{ width: `${Math.round((entry.value / maxZone) * 100)}%` }} />
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function ActivityCard({
  range,
  activities,
}: {
  range: DashboardRange
  activities: Array<{ t: string; act: string; by: string; name: string }>
}) {
  return (
    <div className="card pad" data-testid="activity-card">
      <div className="ct">Aktiviti Terkini</div>
      <div className="cs">{range.label}</div>
      <div style={{ marginTop: 14 }}>
        {activities.length ? (
          activities.map((activity, i) => {
            const tag = activityTag(activity.act)
            return (
              <div className="ac-row" key={i} data-testid={`activity-${i}`}>
                <div className="ac-tag" style={{ background: tag.bg, color: tag.fg }}>
                  {tag.label}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="ac-txt">
                    {titleCaseName(activity.by) || '?'} — {activity.act} ({activity.name.toUpperCase()})
                  </div>
                  <div className="ac-time">{relTime(activity.t)}</div>
                </div>
              </div>
            )
          })
        ) : (
          <div className="empty-s" style={{ padding: '14px 0' }}>
            Tiada aktiviti dalam tempoh ini.
          </div>
        )}
      </div>
    </div>
  )
}