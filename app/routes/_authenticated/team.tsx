import { createFileRoute, useNavigate, type SearchSchemaInput } from '@tanstack/react-router'
import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '../../lib/auth/auth-context'
import { useCollection } from '../../lib/hooks/use-collection'
import { subscribeToLeads } from '../../lib/db/leads'
import { subscribeToUsers, type UserRecord } from '../../lib/db/users'
import { subscribeToTargets, type ConfigInput } from '../../lib/db/config'
import { activeAgentNames, titleCaseName } from '../../lib/domain/agents'
import { getMalaysiaToday } from '../../lib/domain/date'
import { BRANCHES_BY_ZONE, zoneForBranch } from '../../lib/domain/geography'
import { rankAgentsByMonth, type AgentMonthlyStat } from '../../lib/domain/team-leaderboard'
import type { VisibilityUser } from '../../lib/domain/visibility'

export interface TeamSearch {
  zon: string
}

const DEFAULT_SEARCH: TeamSearch = { zon: '' }

const ZONES = BRANCHES_BY_ZONE.map(([zone]) => zone)

export const Route = createFileRoute('/_authenticated/team')({
  validateSearch: (search: Partial<TeamSearch> & SearchSchemaInput): TeamSearch => ({
    zon: typeof search.zon === 'string' ? search.zon : DEFAULT_SEARCH.zon,
  }),
  component: TeamRoute,
})

const C = {
  blue: '#2563eb',
  green: '#16a34a',
}

const AV = ['#2563eb', '#7c3aed', '#d97706', '#0e7490', '#16a34a', '#be185d', '#1d4ed8']
const MON = ['Jan', 'Feb', 'Mac', 'Apr', 'Mei', 'Jun', 'Jul', 'Ogos', 'Sep', 'Okt', 'Nov', 'Dis']

const TARGET_DEFAULTS = { pax: 101, leads: 2040, sales: 500000, spend: 11700 }

/** Matches legacy `nf` (`public/index.html:1403`): whole-number thousands grouping in `en-MY`. */
function nf(n: number): string {
  return Math.round(Number(n) || 0).toLocaleString('en-MY')
}

/** Matches legacy `fmtRM` (`public/index.html:1404`) — the v14 team screen's `actualRM2` is this same string. */
function fmtRM(n: number): string {
  return 'RM ' + nf(n)
}

/** Matches legacy `pct` (`public/index.html:1422`): share of `b` as a whole percent, clamped to 100. */
function pct(a: number, b: number): number {
  return b > 0 ? Math.min(100, Math.round((a / b) * 100)) : 0
}

/** Matches legacy `initial` (`public/index.html:1421`). */
function initial(name: string): string {
  return (String(name || '?').trim()[0] || '?').toUpperCase()
}

/** Matches the v14 team screen's `teamTone` (`public/index.html:4280-4285`): the badge label per progress-to-target. */
function teamTone(pc: number): string {
  if (pc >= 100) return 'Juara bulan ini'
  if (pc >= 75) return 'Atas sasaran'
  if (pc >= 40) return 'Masih memburu'
  return 'Perlu pecut lagi'
}

/** Matches the v14 team screen's close-rate per card (`public/index.html:4299`). */
function closeRate(stat: AgentMonthlyStat): number {
  return stat.leads ? Math.round((stat.closed / stat.leads) * 100) : 0
}

interface TeamEntry extends AgentMonthlyStat {
  branch: string
  rate: number
  pc: number
}

function TeamRoute() {
  const auth = useAuth()
  const { firebase } = Route.useRouteContext()
  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })

  const leads = useCollection(firebase.db, subscribeToLeads)
  const users = useCollection(firebase.db, subscribeToUsers)

  const [targets, setTargets] = useState<ConfigInput | null>(null)
  useEffect(() => subscribeToTargets(firebase.db, setTargets), [firebase.db])

  const user: VisibilityUser | null = auth.status === 'authenticated' ? auth.user : null
  const agentNames = useMemo(() => activeAgentNames(users), [users])
  const usersByName = useMemo(
    () => new Map(users.map((u) => [String(u.name ?? '').trim(), u])),
    [users],
  )

  // The leaderboard is always the current Malaysia calendar month — matching
  // legacy `curMo()` (`public/index.html:1581`), read through 03's Malaysia-time
  // convention instead of the UTC-offset trick.
  const today = getMalaysiaToday(new Date())
  const [year, month1based] = today.split('-').map(Number)
  const month = month1based - 1

  const salesTarget = useMemo(() => {
    const merged = { ...TARGET_DEFAULTS, ...(targets ?? {}) }
    return parseFloat(String(merged.sales)) || 0
  }, [targets])

  // Per-agent target always sizes from the full active-agent count, matching
  // legacy `perTgt` (`public/index.html:4295`) — the zone filter narrows who's
  // *shown*, never the target denominator.
  const perAgentTarget = salesTarget / Math.max(1, agentNames.length)

  // Matches the legacy screen's zone/search name filter (`public/index.html:4290-4294`),
  // minus the header search box, which the new app hasn't ported yet.
  const filteredNames = useMemo(
    () =>
      agentNames.filter((name) => {
        if (!search.zon) return true
        const branch = String(usersByName.get(name)?.cawangan ?? '')
        return zoneForBranch(branch) === search.zon
      }),
    [agentNames, usersByName, search.zon],
  )

  const ranked = useMemo(
    () => rankAgentsByMonth(leads, user, filteredNames, month, year),
    [leads, user, filteredNames, month, year],
  )

  const entries: TeamEntry[] = useMemo(
    () =>
      ranked.map((stat) => ({
        ...stat,
        branch: String(usersByName.get(stat.name)?.cawangan ?? '') || '—',
        rate: closeRate(stat),
        pc: pct(stat.sales, perAgentTarget),
      })),
    [ranked, usersByName, perAgentTarget],
  )

  const totals = useMemo(
    () =>
      entries.reduce(
        (acc, entry) => {
          acc.leads += entry.leads
          acc.closed += entry.closed
          acc.pax += entry.pax
          acc.sales += entry.sales
          return acc
        },
        { leads: 0, closed: 0, pax: 0, sales: 0 },
      ),
    [entries],
  )

  const avgClose = entries.length
    ? Math.round(entries.reduce((sum, entry) => sum + entry.rate, 0) / entries.length)
    : 0

  function updateSearch(patch: Partial<TeamSearch>) {
    navigate({ replace: true, search: (prev) => ({ ...prev, ...patch }) })
  }

  return (
    <div className="wrap team-screen" data-testid="team-screen">
      <div className="team-hero">
        <div className="team-hero-top">
          <div>
            <div className="team-hero-title">
              Prestasi Pasukan — {MON[month]} {year}
            </div>
            <div className="team-hero-sub">Ranking live ikut jualan sebenar untuk hidupkan persaingan antara agent.</div>
          </div>
          <ZoneChips active={search.zon} onPick={(zon) => updateSearch({ zon })} />
        </div>
        <div className="team-pills">
          <div className="hero-pill" data-testid="team-count">
            {entries.length} agent dipaparkan
          </div>
          <div className="hero-pill">Sasaran seorang: {fmtRM(Math.round(perAgentTarget))}</div>
          <div className="hero-pill">Jumlah pax: {nf(totals.pax)}</div>
        </div>
        <div className="team-summary-v14">
          <div className="box" data-testid="team-total-sales">
            <div className="lb">Jumlah Jualan Pasukan</div>
            <div className="val">{fmtRM(totals.sales)}</div>
          </div>
          <div className="box" data-testid="team-total-leads">
            <div className="lb">Jumlah Leads</div>
            <div className="val">{nf(totals.leads)}</div>
          </div>
          <div className="box" data-testid="team-total-closed">
            <div className="lb">Jumlah Close</div>
            <div className="val">{nf(totals.closed)}</div>
          </div>
          <div className="box" data-testid="team-avg-close">
            <div className="lb">Purata Kadar Close</div>
            <div className="val">{avgClose}%</div>
          </div>
        </div>
      </div>

      <div className="team-stage">
        {entries.length ? (
          <div className="team-podium-v14">
            {[1, 0, 2]
              .filter((i) => entries[i])
              .map((i) => (
                <PodiumCard
                  key={entries[i].name}
                  entry={entries[i]}
                  realRank={entries.findIndex((e) => e.name === entries[i].name) + 1}
                  perAgentTarget={perAgentTarget}
                  usersByName={usersByName}
                  agentNames={agentNames}
                />
              ))}
          </div>
        ) : null}
        {entries.length ? (
          <div className="team-grid-v14">
            {entries.map((entry, idx) => (
              <AgentCard
                key={entry.name}
                entry={entry}
                rank={idx + 1}
                perAgentTarget={perAgentTarget}
                usersByName={usersByName}
                agentNames={agentNames}
              />
            ))}
          </div>
        ) : (
          <div className="card empty">
            <div className="empty-t">Tiada agent ditemui</div>
            <div className="empty-s">Cuba tukar penapis zon anda</div>
          </div>
        )}
      </div>
    </div>
  )
}

function ZoneChips({ active, onPick }: { active: string; onPick: (zon: string) => void }) {
  return (
    <div className="leads-chips" role="tablist" aria-label="Tapis zon">
      {['', ...ZONES].map((zone) => (
        <button
          key={zone || 'semua'}
          type="button"
          className={`as-chip${active === zone ? ' on' : ''}`}
          data-testid={`zon-chip-${zone || 'semua'}`}
          onClick={() => onPick(active === zone ? '' : zone)}
        >
          <span className="sq" style={{ background: zone ? C.blue : '#9aa5ba' }} />
          {zone || 'Semua zon'}
        </button>
      ))}
    </div>
  )
}

function TeamAvatar({
  name,
  usersByName,
  agentNames,
  size,
}: {
  name: string
  usersByName: Map<string, UserRecord>
  agentNames: string[]
  size: number
}) {
  const photoURL = usersByName.get(name)?.photoURL
  if (typeof photoURL === 'string' && photoURL) {
    return <img className={`av av-img av${size}`} src={photoURL} alt={name} referrerPolicy="no-referrer" />
  }
  const index = agentNames.indexOf(name)
  const color = AV[(index >= 0 ? index : 0) % AV.length]
  return (
    <div className={`av av${size}`} style={{ background: color }}>
      {initial(name)}
    </div>
  )
}

function PodiumCard({
  entry,
  realRank,
  perAgentTarget,
  usersByName,
  agentNames,
}: {
  entry: TeamEntry
  realRank: number
  perAgentTarget: number
  usersByName: Map<string, UserRecord>
  agentNames: string[]
}) {
  const cls = realRank === 1 ? 'first' : realRank === 2 ? 'second' : 'third'
  return (
    <div className={`podium-v14 ${cls}`} data-testid={`podium-card-${entry.name}`}>
      {realRank === 1 ? <div className="crown">👑</div> : null}
      <div className="rank">{realRank}</div>
      <div className="head">
        <TeamAvatar name={entry.name} usersByName={usersByName} agentNames={agentNames} size={62} />
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className="name">{titleCaseName(entry.name)}</div>
          <div className="sub">{entry.branch}</div>
        </div>
      </div>
      <div className="tag">
        #{realRank} · {teamTone(entry.pc)}
      </div>
      <div className="money">{fmtRM(entry.sales)}</div>
      <div className="mini">
        <div className="m">
          <div className="v">{nf(entry.leads)}</div>
          <div className="l">Leads</div>
        </div>
        <div className="m">
          <div className="v">{nf(entry.closed)}</div>
          <div className="l">Close</div>
        </div>
        <div className="m">
          <div className="v">{nf(entry.pax)}</div>
          <div className="l">Pax</div>
        </div>
        <div className="m">
          <div className="v">{entry.rate}%</div>
          <div className="l">Kadar</div>
        </div>
      </div>
      <div className="prog">
        <div className="row">
          <span>Jualan vs sasaran</span>
          <span>
            {fmtRM(entry.sales)} / {fmtRM(Math.round(perAgentTarget))}
          </span>
        </div>
        <div className="bar">
          <div style={{ width: `${Math.min(100, entry.pc)}%` }} />
        </div>
      </div>
    </div>
  )
}

function AgentCard({
  entry,
  rank,
  perAgentTarget,
  usersByName,
  agentNames,
}: {
  entry: TeamEntry
  rank: number
  perAgentTarget: number
  usersByName: Map<string, UserRecord>
  agentNames: string[]
}) {
  return (
    <div className="agent-card-v14" data-testid={`agent-card-${entry.name}`}>
      <div className="num">#{rank}</div>
      <div className="top">
        <TeamAvatar name={entry.name} usersByName={usersByName} agentNames={agentNames} size={54} />
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className="name">{titleCaseName(entry.name)}</div>
          <div className="sub">{entry.branch}</div>
          <div className="tag">{teamTone(entry.pc)}</div>
        </div>
      </div>
      <div className="stats">
        <div className="stat" data-testid={`card-${entry.name}-leads`}>
          <div className="v">{nf(entry.leads)}</div>
          <div className="l">Leads</div>
        </div>
        <div className="stat" data-testid={`card-${entry.name}-closed`}>
          <div className="v" style={{ color: C.green }}>
            {nf(entry.closed)}
          </div>
          <div className="l">Close</div>
        </div>
        <div className="stat" data-testid={`card-${entry.name}-pax`}>
          <div className="v">{nf(entry.pax)}</div>
          <div className="l">Pax</div>
        </div>
        <div className="stat" data-testid={`card-${entry.name}-rate`}>
          <div className="v">{entry.rate}%</div>
          <div className="l">Kadar</div>
        </div>
      </div>
      <div className="bottom">
        <div>
          <div className="lb">Jualan semasa</div>
          <div className="val" data-testid={`card-${entry.name}-sales`}>
            {fmtRM(entry.sales)}
          </div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div className="lb">Sasaran agent</div>
          <div className="lb" style={{ fontSize: 14, color: '#0f172a' }}>
            {fmtRM(Math.round(perAgentTarget))}
          </div>
        </div>
      </div>
      <div className="progress">
        <div className="row">
          <span>Progress ke sasaran</span>
          <span>{entry.pc}%</span>
        </div>
        <div className="bar">
          <div style={{ width: `${Math.min(100, entry.pc)}%` }} />
        </div>
      </div>
    </div>
  )
}