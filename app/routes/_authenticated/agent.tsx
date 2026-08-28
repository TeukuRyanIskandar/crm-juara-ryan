import { createFileRoute, useNavigate, type SearchSchemaInput } from '@tanstack/react-router'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useAuth } from '../../lib/auth/auth-context'
import { useCollection } from '../../lib/hooks/use-collection'
import { useDoc } from '../../lib/hooks/use-doc'
import { subscribeToUsers, saveUser, type UserRecord } from '../../lib/db/users'
import { subscribeToLeads, updateLead } from '../../lib/db/leads'
import { saveStateAssignments, subscribeToStateAssignments } from '../../lib/db/config'
import { BRANCHES_BY_ZONE, ZONES_BY_STATE, zoneForBranch } from '../../lib/domain/geography'
import { activeAgentNames, titleCaseName } from '../../lib/domain/agents'
import {
  ALL_STATES_COVERAGE,
  agentStates,
  type StateAssignments,
} from '../../lib/domain/assignment'
import { isSuperadmin, ROLES, type Role } from '../../lib/domain/roles'
import { normalizePhoneMY } from '../../lib/domain/phone'
import { ConfirmModal } from '../../components/ConfirmModal'

export interface AgentSearch {
  filter: string
  q: string
  sortBranch: boolean
}

const DEFAULT_SEARCH: AgentSearch = { filter: 'semua', q: '', sortBranch: false }

const STATUS_FILTERS: ReadonlyArray<{ value: string; label: string; color: string }> = [
  { value: 'semua', label: 'Semua', color: '#9aa5ba' },
  { value: 'active', label: 'Aktif', color: '#16a34a' },
  { value: 'pending', label: 'Menunggu', color: '#f59e0b' },
  { value: 'inactive', label: 'Nyahaktif', color: '#9aa5ba' },
]

const ROLE_PILL: Record<Role, { bg: string; fg: string; label: string }> = {
  superadmin: { bg: '#f0e9ff', fg: '#6d28d9', label: 'Super Admin' },
  admin: { bg: '#e8f0ff', fg: '#1d4ed8', label: 'Admin' },
  agent: { bg: '#f2f5fb', fg: '#4a5568', label: 'Agent' },
}

const STATUS_PILL: Record<string, { bg: string; fg: string; dot: string; label: string }> = {
  active: { bg: '#e7f6ec', fg: '#15803d', dot: '#16a34a', label: 'Aktif' },
  pending: { bg: '#fdf0e0', fg: '#b45309', dot: '#f59e0b', label: 'Menunggu' },
  inactive: { bg: '#f2f5fb', fg: '#5b6880', dot: '#9aa5ba', label: 'Nyahaktif' },
}

const AV = ['#2563eb', '#7c3aed', '#d97706', '#0e7490', '#16a34a', '#be185d', '#1d4ed8']
const MON = ['Jan', 'Feb', 'Mac', 'Apr', 'Mei', 'Jun', 'Jul', 'Ogos', 'Sep', 'Okt', 'Nov', 'Dis']

const BRANCH_COUNT = BRANCHES_BY_ZONE.reduce((sum, [, branches]) => sum + branches.length, 0)

/** Ported from legacy `relTime` (`public/index.html:1409`). */
function relTime(iso: unknown): string {
  if (typeof iso !== 'string' && typeof iso !== 'number') return '—'
  const d = new Date(iso)
  if (isNaN(d.getTime())) return '—'
  const s = Math.max(0, (Date.now() - d.getTime()) / 1000)
  if (s < 60) return 'Baru sahaja'
  if (s < 3600) return Math.floor(s / 60) + ' minit lalu'
  if (s < 86400) return Math.floor(s / 3600) + ' jam lalu'
  if (s < 86400 * 2) return 'Semalam'
  if (s < 86400 * 30) return Math.floor(s / 86400) + ' hari lalu'
  if (s < 86400 * 365) return Math.max(1, Math.round(s / (86400 * 30))) + ' bulan lalu'
  return `${d.getDate()} ${MON[d.getMonth()]} ${d.getFullYear()}`
}

/** Ported from legacy `initial` (`public/index.html:1421`). */
function initial(name: string): string {
  return (String(name || '?').trim()[0] || '?').toUpperCase()
}

export const Route = createFileRoute('/_authenticated/agent')({
  validateSearch: (search: Partial<AgentSearch> & SearchSchemaInput): AgentSearch => ({
    filter: typeof search.filter === 'string' && search.filter ? search.filter : DEFAULT_SEARCH.filter,
    q: typeof search.q === 'string' ? search.q : DEFAULT_SEARCH.q,
    sortBranch: search.sortBranch === true,
  }),
  component: AgentRoute,
})

function AgentRoute() {
  const auth = useAuth()
  const { firebase } = Route.useRouteContext()
  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })

  const users = useCollection(firebase.db, subscribeToUsers)
  const leads = useCollection(firebase.db, subscribeToLeads)
  const assignments = useDoc<StateAssignments>(firebase.db, subscribeToStateAssignments)

  const user = auth.status === 'authenticated' ? auth.user : null
  const canManage = isSuperadmin(user?.role ?? 'agent')

  const activeCount = useMemo(() => users.filter((u) => u.status === 'active').length, [users])
  const pendingCount = useMemo(() => users.filter((u) => u.status === 'pending').length, [users])

  const agentNames = useMemo(() => activeAgentNames(users), [users])

  const leadsByAgent = useMemo(() => {
    const map = new Map<string, number>()
    for (const l of leads) {
      const name = String(l.agent ?? '').trim()
      if (!name) continue
      map.set(name, (map.get(name) ?? 0) + 1)
    }
    return map
  }, [leads])

  const filtered = useMemo(() => {
    const q = search.q.trim().toLowerCase()
    let list = users.filter((u) => {
      if (search.filter !== 'semua' && u.status !== search.filter) return false
      if (q && !(`${u.name ?? ''} ${u.email ?? ''} ${u.cawangan ?? ''}`.toLowerCase().includes(q))) return false
      return true
    })
    if (search.sortBranch) {
      list = list
        .slice()
        .sort(
          (a, b) =>
            String(a.cawangan ?? '').localeCompare(String(b.cawangan ?? '')) ||
            String(a.name ?? '').localeCompare(String(b.name ?? '')),
        )
    }
    return list
  }, [users, search.filter, search.q, search.sortBranch])

  function updateSearch(patch: Partial<AgentSearch>) {
    navigate({ replace: true, search: (prev) => ({ ...prev, ...patch }) })
  }

  const [editing, setEditing] = useState<{ id: string; user: UserRecord } | null>(null)
  const [showAdd, setShowAdd] = useState(false)
  const [confirmReject, setConfirmReject] = useState<UserRecord | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [ngOpen, setNgOpen] = useState<Record<string, boolean>>({})
  const [assignBusy, setAssignBusy] = useState(false)

  useEffect(() => {
    if (!toast) return
    const id = setTimeout(() => setToast(null), 3000)
    return () => clearTimeout(id)
  }, [toast])

  async function approveUser(u: UserRecord) {
    setBusy(true)
    setError(null)
    try {
      await saveUser(firebase.db, String(u.email || u._id), { status: 'active' })
      setToast(`${u.name || u.email || u._id} diluluskan.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ralat tidak diketahui.')
    } finally {
      setBusy(false)
    }
  }

  async function rejectUser() {
    if (!confirmReject) return
    setBusy(true)
    setError(null)
    try {
      await saveUser(firebase.db, String(confirmReject.email || confirmReject._id), { status: 'inactive' })
      setToast(`Permintaan ${confirmReject.name || confirmReject.email || confirmReject._id} ditolak.`)
      setConfirmReject(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ralat tidak diketahui.')
    } finally {
      setBusy(false)
    }
  }

  async function toggleUserStatus(u: UserRecord) {
    const next = u.status === 'active' ? 'inactive' : 'active'
    setBusy(true)
    setError(null)
    try {
      await saveUser(firebase.db, String(u.email || u._id), { status: next })
      setToast(`${u.name || u.email || u._id} kini ${STATUS_PILL[next]?.label ?? next}.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ralat tidak diketahui.')
    } finally {
      setBusy(false)
    }
  }

  async function persistAssignments(next: StateAssignments) {
    setAssignBusy(true)
    setError(null)
    try {
      await saveStateAssignments(firebase.db, next)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ralat tidak diketahui.')
    } finally {
      setAssignBusy(false)
    }
  }

  function ngToggle(name: string, state: string) {
    const current = agentStates(assignments, name)
    let nextStates = current
    if (nextStates.indexOf(ALL_STATES_COVERAGE) >= 0) nextStates = []
    const i = nextStates.indexOf(state)
    if (i >= 0) nextStates = nextStates.filter((s) => s !== state)
    else nextStates = [...nextStates, state]
    setNgOpen((prev) => ({ ...prev, [name]: true }))
    void persistAssignments({ ...(assignments ?? {}), [name]: nextStates })
  }

  function ngToggleAll(name: string) {
    const isAll = agentStates(assignments, name).includes(ALL_STATES_COVERAGE)
    const next = isAll ? [] : [ALL_STATES_COVERAGE]
    setNgOpen((prev) => ({ ...prev, [name]: true }))
    void persistAssignments({ ...(assignments ?? {}), [name]: next })
  }

  return (
    <div className="wrap agent-screen" data-testid="agent-screen">
      <div className="ag-bar" style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'center' }}>
        {canManage ? (
          <button type="button" className="btn-b" data-testid="ag-add-btn" onClick={() => setShowAdd(true)}>
            Daftar Agent Baru
          </button>
        ) : null}
        <button
          type="button"
          className={`btn-o${search.sortBranch ? ' on' : ''}`}
          data-testid="ag-sort-branch"
          onClick={() => updateSearch({ sortBranch: !search.sortBranch })}
        >
          Susun ikut cawangan
        </button>
        <div style={{ flex: 1 }} />
        <div className="ag-stat">
          <span className="ag-sv">{activeCount}</span>
          <span className="ag-sl">aktif</span>
        </div>
        <div className="ag-stat">
          <span className="ag-sv">{pendingCount}</span>
          <span className="ag-sl">jemputan tertunggak</span>
        </div>
        <div className="ag-stat">
          <span className="ag-sv">{BRANCH_COUNT}</span>
          <span className="ag-sl">cawangan</span>
        </div>
      </div>

      <div className="card">
        <div className="km-fhd">
          <div style={{ flex: 1, minWidth: 200 }}>
            <div className="ct">Senarai Agent</div>
            <div className="cs">{filtered.length} daripada {users.length} akaun dipaparkan</div>
          </div>
          <div className="leads-chips" role="tablist" aria-label="Tapis akses">
            {STATUS_FILTERS.map((ch) => (
              <button
                key={ch.value}
                type="button"
                className={`as-chip${search.filter === ch.value ? ' on' : ''}`}
                data-testid={`ag-chip-${ch.value}`}
                onClick={() => updateSearch({ filter: ch.value })}
              >
                <span className="sq" style={{ background: ch.color }} />
                {ch.label}
              </button>
            ))}
          </div>
          <input
            className="leads-search km-search"
            type="search"
            placeholder="Cari agent..."
            value={search.q}
            onChange={(e) => updateSearch({ q: e.target.value })}
            aria-label="Cari agent"
          />
        </div>

        {filtered.length ? (
          <div className="tblwrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Agent</th>
                  <th>Peranan</th>
                  <th>Cawangan</th>
                  <th className="r">Lead Dipegang</th>
                  <th>Akses</th>
                  <th>Aktif Terakhir</th>
                  <th className="r">Tindakan</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((u) => (
                  <AgentRow
                    key={u._id}
                    user={u}
                    held={leadsByAgent.get(String(u.name ?? '').trim()) ?? 0}
                    canManage={canManage}
                    busy={busy}
                    onApprove={() => approveUser(u)}
                    onReject={() => {
                      setError(null)
                      setConfirmReject(u)
                    }}
                    onToggleStatus={() => toggleUserStatus(u)}
                    onEdit={() => {
                      setError(null)
                      setEditing({ id: u._id, user: u })
                    }}
                  />
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty">
            <div className="empty-t">Tiada agent ditemui</div>
            <div className="empty-s">Cuba tukar penapis akses atau kosongkan carian</div>
          </div>
        )}
      </div>

      {canManage ? (
        <>
          <div className="card">
            <div className="km-fhd" style={{ borderBottom: 'none' }}>
              <div style={{ flex: 1, minWidth: 200 }}>
                <div className="ct">Agihan Negeri</div>
                <div className="cs">
                  Lead baharu diagih automatik kepada agent yang menjaga negeri pelanggan · klik kad untuk tetapkan
                </div>
              </div>
            </div>
          </div>
          {error ? (
            <div className="lead-form-error" role="alert" data-testid="ag-ng-error">
              {error}
            </div>
          ) : null}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 1560 }} data-testid="ag-ng-list">
            {agentNames.length ? (
              agentNames.map((name) => (
                <NgCard
                  key={name}
                  name={name}
                  branch={users.find((u) => String(u.name ?? '').trim() === name)?.cawangan}
                  photoURL={
                    typeof users.find((u) => String(u.name ?? '').trim() === name)?.photoURL === 'string'
                      ? String(users.find((u) => String(u.name ?? '').trim() === name)?.photoURL)
                      : undefined
                  }
                  assignments={assignments}
                  open={!!ngOpen[name]}
                  busy={assignBusy}
                  onToggleOpen={() => setNgOpen((prev) => ({ ...prev, [name]: !prev[name] }))}
                  onToggleState={(state) => ngToggle(name, state)}
                  onToggleAll={() => ngToggleAll(name)}
                />
              ))
            ) : (
              <div className="card empty">
                <div className="empty-t">Tiada agent aktif</div>
                <div className="empty-s">Luluskan akses agent terlebih dahulu untuk menetapkan agihan negeri</div>
              </div>
            )}
          </div>
        </>
      ) : null}

      {canManage && showAdd ? (
        <UserFormModal
          mode="add"
          busy={busy}
          error={error}
          users={users}
          onClose={() => {
            setShowAdd(false)
            setError(null)
          }}
          onSubmit={async (data) => {
            setBusy(true)
            setError(null)
            try {
              await saveUser(firebase.db, data.email, {
                email: data.email,
                name: data.name,
                phone: data.phone,
                cawangan: data.cawangan,
                role: data.role,
                status: 'active',
                createdAt: new Date().toISOString(),
              })
              setShowAdd(false)
              setToast('Agent disimpan.')
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Ralat tidak diketahui.')
            } finally {
              setBusy(false)
            }
          }}
        />
      ) : null}

      {canManage && editing ? (
        <UserFormModal
          mode="edit"
          user={editing.user}
          busy={busy}
          error={error}
          users={users}
          onClose={() => {
            setEditing(null)
            setError(null)
          }}
          onSubmit={async (data) => {
            setBusy(true)
            setError(null)
            try {
              const oldName = String(editing.user.name ?? '').trim()
              await saveUser(firebase.db, String(editing.user.email || editing.user._id), {
                name: data.name,
                phone: data.phone,
                cawangan: data.cawangan,
                role: data.role,
              })
              // Rename fan-out: every lead whose `agent` matched the old name
              // follows the agent to the new name. Preserved as a serial
              // non-batched loop per the migration spec (deliberate wart).
              if (oldName && oldName !== data.name) {
                const affected = leads.filter((l) => String(l.agent ?? '').trim() === oldName)
                for (const l of affected) {
                  await updateLead(firebase.db, l._id, { agent: data.name })
                }
              }
              setEditing(null)
              setToast('Agent disimpan.')
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Ralat tidak diketahui.')
            } finally {
              setBusy(false)
            }
          }}
        />
      ) : null}

      {canManage && confirmReject ? (
        <ConfirmModal
          title="Tolak Permintaan Akses"
          body={
            <>
              Permintaan akses <b>{String(confirmReject.name ?? confirmReject.email ?? confirmReject._id)}</b> akan
              ditolak — akaun ditanda sebagai tidak aktif.
            </>
          }
          okLabel="Tolak"
          busy={busy}
          error={error}
          testIdPrefix="ag"
          onConfirm={rejectUser}
          onCancel={() => {
            setConfirmReject(null)
            setError(null)
          }}
        />
      ) : null}

      {toast ? (
        <div className="km-toast" role="status" data-testid="ag-toast">
          {toast}
        </div>
      ) : null}
    </div>
  )
}

function Avatar({ name, photoURL, size }: { name: string; photoURL?: string; size: number }) {
  const idx = Math.abs([...name].reduce((acc, c) => acc + c.charCodeAt(0), 0)) % AV.length
  const color = AV[idx]
  if (typeof photoURL === 'string' && photoURL) {
    return (
      <img
        className={`av av-img av${size}`}
        src={photoURL}
        alt={name}
        referrerPolicy="no-referrer"
        style={{ width: size, height: size }}
      />
    )
  }
  return (
    <div className={`av av${size}`} style={{ background: color, width: size, height: size }}>
      {initial(name)}
    </div>
  )
}

function AgentRow({
  user,
  held,
  canManage,
  busy,
  onApprove,
  onReject,
  onToggleStatus,
  onEdit,
}: {
  user: UserRecord
  held: number
  canManage: boolean
  busy: boolean
  onApprove: () => void
  onReject: () => void
  onToggleStatus: () => void
  onEdit: () => void
}) {
  const name = String(user.name ?? '').trim()
  const email = String(user.email ?? user._id ?? '')
  const role = (ROLES as readonly string[]).includes(String(user.role)) ? (String(user.role) as Role) : 'agent'
  const status = String(user.status ?? 'inactive')
  const branch = String(user.cawangan ?? '')
  const zone = zoneForBranch(branch)
  const sp = STATUS_PILL[status] ?? STATUS_PILL.inactive
  const rp = ROLE_PILL[role]
  const isPending = status === 'pending'

  return (
    <tr data-testid={`ag-row-${email}`}>
      <td>
        <div style={{ display: 'flex', alignItems: 'center', gap: '13px' }}>
          <Avatar name={name || email} photoURL={typeof user.photoURL === 'string' ? user.photoURL : undefined} size={42} />
          <div>
            <div className="ld-name">{titleCaseName(name) || '—'}</div>
            <div className="ld-meta" style={{ color: '#2563eb' }}>{email}</div>
          </div>
        </div>
      </td>
      <td>
        <span className="role-pill" style={{ background: rp.bg, color: rp.fg }}>{rp.label}</span>
      </td>
      <td>
        <div className="ag-br">{branch || '—'}</div>
        <div className="ag-zn">{zone ?? '—'}</div>
      </td>
      <td className="r">
        <span className="ag-held">{held}</span>
      </td>
      <td>
        {isPending && canManage ? (
          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              type="button"
              className="rc-restore"
              data-testid={`ag-approve-${email}`}
              style={{ padding: '8px 13px', fontSize: '14.5px' }}
              onClick={onApprove}
              disabled={busy}
            >
              Luluskan
            </button>
            <button
              type="button"
              className="ic42 ic-rd"
              data-testid={`ag-reject-${email}`}
              style={{ width: 38, height: 38 }}
              title="Tolak"
              onClick={onReject}
              disabled={busy}
            >
              ×
            </button>
          </div>
        ) : (
          <span className="pill" style={{ background: sp.bg, color: sp.fg }}>
            <span className="dot" style={{ background: sp.dot }} />
            {sp.label}
          </span>
        )}
      </td>
      <td>
        <span className="ag-last">
          {user.lastLogin ? relTime(user.lastLogin) : 'Belum log masuk'}
        </span>
      </td>
      <td className="r">
        {canManage ? (
          <div style={{ display: 'flex', gap: '9px', justifyContent: 'flex-end' }}>
            <button
              type="button"
              className="ic42 ic-ed"
              data-testid={`ag-edit-${email}`}
              title="Kemaskini agent"
              aria-label={`Kemaskini ${name || email}`}
              onClick={onEdit}
              disabled={busy}
            >
              ✎
            </button>
            <button
              type="button"
              className="ic42 ic-mr"
              data-testid={`ag-toggle-${email}`}
              title={status === 'active' ? 'Nyahaktifkan' : 'Aktifkan'}
              aria-label={status === 'active' ? 'Nyahaktifkan' : 'Aktifkan'}
              onClick={onToggleStatus}
              disabled={busy}
            >
              ⏻
            </button>
          </div>
        ) : (
          <span style={{ color: '#c3cbdb' }}>—</span>
        )}
      </td>
    </tr>
  )
}

interface UserFormData {
  email: string
  name: string
  phone: string
  cawangan: string
  role: Role
}

function UserFormModal({
  mode,
  user,
  busy,
  error,
  users,
  onClose,
  onSubmit,
}: {
  mode: 'add' | 'edit'
  user?: UserRecord
  busy: boolean
  error: string | null
  users: UserRecord[]
  onClose: () => void
  onSubmit: (data: UserFormData) => void
}) {
  const [email, setEmail] = useState(String(user?.email ?? user?._id ?? ''))
  const [name, setName] = useState(String(user?.name ?? ''))
  const [phone, setPhone] = useState(String(user?.phone ?? ''))
  const [cawangan, setCawangan] = useState(String(user?.cawangan ?? ''))
  const [role, setRole] = useState<Role>(
    (ROLES as readonly string[]).includes(String(user?.role)) ? (String(user?.role) as Role) : 'agent',
  )
  const [localError, setLocalError] = useState<string | null>(null)

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    const trimmedEmail = email.trim().toLowerCase()
    const trimmedName = name.trim()
    const normalizedPhone = normalizePhoneMY(phone)
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setLocalError('E-mel tidak sah.')
      return
    }
    if (!trimmedName) {
      setLocalError('Nama penuh wajib diisi.')
      return
    }
    if (!normalizedPhone || normalizedPhone.length < 10) {
      setLocalError('No. WhatsApp wajib (cth: 60123456789).')
      return
    }
    // A different active user already using this display name would collide
    // with the lead-by-name rename fan-out — block it, matching legacy.
    const clash = users.find(
      (u) =>
        String(u.email ?? '').toLowerCase() !== trimmedEmail &&
        u.status === 'active' &&
        String(u.name ?? '').trim().toLowerCase() === trimmedName.toLowerCase(),
    )
    if (clash) {
      setLocalError(`Nama "${trimmedName}" sudah digunakan agent lain.`)
      return
    }
    setLocalError(null)
    onSubmit({ email: trimmedEmail, name: trimmedName, phone: normalizedPhone, cawangan, role })
  }

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-title">{mode === 'add' ? 'Daftar Agent Baru' : 'Kemaskini Agent'}</div>
        <form className="km-form" data-testid="ag-form" onSubmit={handleSubmit}>
          <div className="f-row">
            <label className="f-lb" htmlFor="ag-email">E-mel</label>
            <input
              className="f-in"
              id="ag-email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={mode === 'edit'}
              data-testid="ag-form-email"
            />
          </div>
          <div className="f-row">
            <label className="f-lb" htmlFor="ag-name">Nama penuh</label>
            <input className="f-in" id="ag-name" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="f-row">
            <label className="f-lb" htmlFor="ag-phone">No. WhatsApp</label>
            <input className="f-in" id="ag-phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </div>
          <div className="f-row">
            <label className="f-lb" htmlFor="ag-cawangan">Cawangan</label>
            <select className="f-in" id="ag-cawangan" value={cawangan} onChange={(e) => setCawangan(e.target.value)}>
              <option value="">— Pilih Cawangan —</option>
              {BRANCHES_BY_ZONE.map(([zone, branches]) => (
                <optgroup key={zone} label={zone}>
                  {branches.map((b) => (
                    <option key={b} value={b}>{b}</option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>
          <div className="f-row">
            <label className="f-lb" htmlFor="ag-role">Peranan</label>
            <select
              className="f-in"
              id="ag-role"
              value={role}
              onChange={(e) => setRole(e.target.value as Role)}
              data-testid="ag-form-role"
            >
              {ROLES.map((r) => (
                <option key={r} value={r}>{ROLE_PILL[r].label}</option>
              ))}
            </select>
          </div>
          {(localError || error) ? (
            <div className="lead-form-error" role="alert">{localError || error}</div>
          ) : null}
          <div className="km-form-ft">
            <div style={{ flex: 1 }} />
            <button type="button" className="btn-ghost" onClick={onClose} disabled={busy}>Batal</button>
            <button type="submit" className="btn-b" disabled={busy} data-testid="ag-form-save">
              {busy ? 'Menyimpan...' : 'Simpan'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

const Chevron = () => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.5"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <polyline points="6 9 12 15 18 9" />
  </svg>
)

function NgCard({
  name,
  branch,
  photoURL,
  assignments,
  open,
  busy,
  onToggleOpen,
  onToggleState,
  onToggleAll,
}: {
  name: string
  branch?: unknown
  photoURL?: string
  assignments: StateAssignments | null
  open: boolean
  busy: boolean
  onToggleOpen: () => void
  onToggleState: (state: string) => void
  onToggleAll: () => void
}) {
  const states = agentStates(assignments, name)
  const isAll = states.includes(ALL_STATES_COVERAGE)
  const sum = isAll ? (
    <span className="ng-sum" style={{ background: '#e7f6ec', color: '#15803d' }}>Semua Negeri</span>
  ) : states.length ? (
    <span className="ng-sum" style={{ background: '#e8f0ff', color: '#1d4ed8' }}>{states.length} negeri</span>
  ) : (
    <span className="ng-sum" style={{ background: '#f2f5fb', color: '#8a95ab' }}>Belum ditetapkan</span>
  )

  return (
    <div className="ng-card" data-testid={`ag-ng-card-${name}`}>
      <div
        className="ng-hd"
        data-testid={`ag-ng-head-${name}`}
        onClick={onToggleOpen}
        role="button"
        aria-expanded={open}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            onToggleOpen()
          }
        }}
      >
        <Avatar name={name} photoURL={photoURL} size={38} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: '16.5px', fontWeight: 700 }}>{titleCaseName(name)}</div>
          <div style={{ fontSize: '14px', color: '#79869e', marginTop: 2 }}>
            {typeof branch === 'string' && branch ? branch : '—'}
          </div>
        </div>
        {sum}
        <span style={{ display: 'flex', transform: `rotate(${open ? 180 : 0}deg)`, transition: 'transform .15s' }}>
          <Chevron />
        </span>
      </div>
      {open ? (
        <div className="ng-body">
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}>
            <button
              type="button"
              className={`ng-all${isAll ? ' on' : ''}`}
              data-testid={`ag-ng-all-${name}`}
              onClick={onToggleAll}
              disabled={busy}
            >
              Semua Negeri (HQ)
            </button>
          </div>
          {ZONES_BY_STATE.map(([zone, zoneStates]) => (
            <div key={zone}>
              <div className="ng-zn">{zone}</div>
              <div className="ng-chips">
                {zoneStates.map((s) => {
                  const on = !isAll && states.includes(s)
                  return (
                    <button
                      type="button"
                      key={s}
                      className={`ng-chip${on ? ' on' : ''}`}
                      data-testid={`ag-ng-chip-${name}-${s}`}
                      onClick={() => onToggleState(s)}
                      disabled={busy}
                    >
                      {s}
                    </button>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}
