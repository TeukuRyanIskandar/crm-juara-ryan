import { createFileRoute } from '@tanstack/react-router'
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { useAuth } from '../../lib/auth/auth-context'
import { useCollection } from '../../lib/hooks/use-collection'
import { subscribeToLeads } from '../../lib/db/leads'
import { saveUser, subscribeToUsers, type UserRecord } from '../../lib/db/users'
import { uploadProfilePhoto, removeProfilePhoto } from '../../lib/storage'
import { BRANCHES_BY_ZONE } from '../../lib/domain/geography'
import { normalizePhoneMY } from '../../lib/domain/phone'
import { getMalaysiaToday } from '../../lib/domain/date'
import { agentMonthlyStat } from '../../lib/domain/team-leaderboard'
import { ROLES, type Role } from '../../lib/domain/roles'
import { titleCaseName } from '../../lib/domain/agents'

export const Route = createFileRoute('/_authenticated/profile')({
  component: ProfileRoute,
})

const MON = ['Jan', 'Feb', 'Mac', 'Apr', 'Mei', 'Jun', 'Jul', 'Ogos', 'Sep', 'Okt', 'Nov', 'Dis']

const ROLE_PILL: Record<Role, { bg: string; fg: string; label: string }> = {
  superadmin: { bg: '#f0e9ff', fg: '#6d28d9', label: 'Super Admin' },
  admin: { bg: '#e8f0ff', fg: '#1d4ed8', label: 'Admin' },
  agent: { bg: '#f2f5fb', fg: '#4a5568', label: 'Agent' },
}

const AV = ['#2563eb', '#7c3aed', '#d97706', '#0e7490', '#16a34a', '#be185d', '#1d4ed8']

/** Matches legacy `initial` (`public/index.html:1421`). */
function initial(name: string): string {
  return (String(name || '?').trim()[0] || '?').toUpperCase()
}

/** Matches legacy `relTime` (`public/index.html:1409`). */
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

function fmtK(n: number): string {
  return 'RM ' + Math.round(Number(n) || 0).toLocaleString('en-MY')
}

function ProfileRoute() {
  const auth = useAuth()
  const { firebase } = Route.useRouteContext()

  // Self-only: the screen always operates on the signed-in user's own
  // `juara_users` document. There is no path or param by which a user could
  // target another user's record from here — the email key comes from
  // `auth.user.email`, never from the URL or a selectable list. This is the
  // second acceptance criterion (a user cannot edit another user's profile
  // from this screen) enforced structurally rather than by a runtime check.
  const users = useCollection(firebase.db, subscribeToUsers)
  const leads = useCollection(firebase.db, subscribeToLeads)

  const me = auth.status === 'authenticated' ? auth.user : null
  const myEmail = (me?.email ?? '').toLowerCase()

  // The full record (phone, cawangan, photoURL, lastLogin, createdAt) comes
  // from the users subscription, matching legacy `renderProfil`'s
  // `allUsers.filter(x => x.email === CU.email)` lookup
  // (`public/index.html:2586`). Falls back to the auth context's snapshot
  // until the subscription's first snapshot lands.
  const myRecord: UserRecord | null = useMemo(() => {
    const found = users.find((u) => String(u.email ?? '').toLowerCase() === myEmail)
    return found ?? null
  }, [users, myEmail])

  const role: Role = (ROLES as readonly string[]).includes(me?.role ?? '')
    ? (me!.role as Role)
    : 'agent'
  const rp = ROLE_PILL[role]

  const phone = String(myRecord?.phone ?? '')
  const cawangan = String(myRecord?.cawangan ?? me?.cawangan ?? '')
  const photoURL = String(myRecord?.photoURL ?? me?.photoURL ?? '')
  const lastLogin = myRecord?.lastLogin
  const createdAt = myRecord?.createdAt


  const [editing, setEditing] = useState(false)
  const [phoneInput, setPhoneInput] = useState(phone)
  const [cawanganInput, setCawanganInput] = useState(cawangan)

  // Re-seed local inputs whenever the subscribed record changes — but only
  // when NOT editing. The legacy app read input values fresh from the DOM on
  // save (`$('pf-phone').value`), so a mid-edit subscription update never
  // clobbered what the user had typed. A React controlled input would,
  // though, so this guard preserves the user's in-progress edits instead of
  // overwriting them the moment a snapshot (e.g. the auth context's own
  // `lastLogin` write-back) arrives.
  useEffect(() => {
    if (editing) return
    setPhoneInput(phone)
    setCawanganInput(cawangan)
  }, [phone, cawangan, editing])

  const [busy, setBusy] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!toast) return
    const id = setTimeout(() => setToast(null), 3000)
    return () => clearTimeout(id)
  }, [toast])

  // "Ringkasan Saya" monthly stats — matches legacy `agenStatBulan`
  // (`public/index.html:1660-1664`) via the same Team-leaderboard primitive
  // the Team screen (ticket 13) uses, so profile and leaderboard agree.
  const today = getMalaysiaToday(new Date())
  const [year, month1based] = today.split('-').map(Number)
  const month = month1based - 1
  const held = useMemo(
    () => leads.filter((l) => String(l.agent ?? '') === (me?.name ?? '')).length,
    [leads, me?.name],
  )
  const stat = useMemo(
    () => agentMonthlyStat(leads, me, me?.name ?? '', month, year),
    [leads, me, me?.name, month, year],
  )
  const sejak = createdAt
    ? new Date(createdAt as string | number | Date).getFullYear()
    : '—'

  async function handleSave(e: FormEvent) {
    e.preventDefault()
    if (!me) return
    const normalizedPhone = normalizePhoneMY(phoneInput)
    if (!normalizedPhone || normalizedPhone.length < 10) {
      setError('No. WhatsApp tidak lengkap (cth: 60123456789).')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await saveUser(firebase.db, me.email, {
        phone: normalizedPhone,
        cawangan: cawanganInput,
        updatedAt: new Date().toISOString(),
      })
      setEditing(false)
      setToast('Profil dikemaskini')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ralat tidak diketahui.')
    } finally {
      setBusy(false)
    }
  }

  async function handlePhotoFile(file: File) {
    if (!me) return
    if (!file.type || !file.type.startsWith('image/')) {
      setToast('Sila pilih fail gambar sahaja.')
      return
    }
    if (file.size > 5 * 1024 * 1024) {
      setToast('Saiz gambar maksimum 5MB.')
      return
    }
    setUploading(true)
    setToast('Memuat naik gambar profil…')
    try {
      const url = await uploadProfilePhoto(firebase, me.email, file, file.name)
      await saveUser(firebase.db, me.email, {
        photoURL: url,
        updatedAt: new Date().toISOString(),
      })
      setToast('Gambar profil dikemaskini.')
    } catch (err) {
      setToast(err instanceof Error ? `Ralat muat naik: ${err.message}` : 'Ralat muat naik')
    } finally {
      setUploading(false)
    }
  }

  async function handleRemovePhoto() {
    if (!me) return
    setUploading(true)
    setToast('Membuang gambar profil…')
    try {
      // The previous photo URL is captured before the write so the Storage
      // object can still be cleaned up after the Firestore field is cleared.
      const previousUrl = photoURL
      // Clear the Firestore field first — this is the user-visible state and
      // must not be gated on the Storage DELETE's timing (the storage
      // emulator is noticeably slower under the full test suite). Legacy
      // `buangFotoProfil` (`public/index.html:3857`) only ever did this
      // half, orphaning the Storage object; the new app also deletes it
      // (ticket 27 built `removeProfilePhoto` for exactly this), but as a
      // best-effort follow-up rather than a blocker.
      await saveUser(firebase.db, me.email, {
        photoURL: '',
        updatedAt: new Date().toISOString(),
      })
      if (previousUrl) {
        await removeProfilePhoto(firebase, previousUrl).catch(() => {})
      }
      setToast('Gambar profil dibuang.')
    } catch (err) {
      setToast(err instanceof Error ? `Ralat: ${err.message}` : 'Ralat')
    } finally {
      setUploading(false)
    }
  }

  if (!me) return null

  return (
    <div className="wrap profile-screen" data-testid="profile-screen">
      <div className="pf-grid" style={{ display: 'grid', gridTemplateColumns: 'minmax(280px, 360px) 1fr', gap: '20px', alignItems: 'start' }}>
        <div className="card pad" style={{ textAlign: 'center', padding: '30px 26px' }}>
          <div className="pf-photo-wrap" style={{ position: 'relative', display: 'inline-block' }}>
            {photoURL ? (
              <img
                src={photoURL}
                alt={`Foto profil ${me.name}`}
                referrerPolicy="no-referrer"
                style={{ width: 96, height: 96, borderRadius: '50%', objectFit: 'cover' }}
                data-testid="profile-photo"
              />
            ) : (
              <div
                className="pf-av"
                style={{ width: 96, height: 96, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: AV[0], color: '#fff', fontSize: 36, fontWeight: 700 }}
              >
                {initial(me.name)}
              </div>
            )}
            <button
              type="button"
              className="pf-photo-edit"
              title="Tukar gambar profil"
              aria-label="Tukar gambar profil"
              data-testid="profile-photo-edit"
              onClick={() => fileInputRef.current?.click()}
              style={{ position: 'absolute', bottom: 0, right: 0, background: '#1d4ed8', color: '#fff', border: '3px solid #fff', borderRadius: '50%', width: 34, height: 34, cursor: 'pointer' }}
            >
              ✎
            </button>
          </div>
          <div className="pf-photo-actions" style={{ display: 'flex', gap: '10px', justifyContent: 'center', marginTop: '12px' }}>
            <button
              type="button"
              className="pf-photo-link"
              data-testid="profile-photo-pick"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
            >
              Tukar gambar
            </button>
            {photoURL ? (
              <button
                type="button"
                className="pf-photo-link danger"
                data-testid="profile-photo-remove"
                onClick={handleRemovePhoto}
                disabled={uploading}
              >
                Buang gambar
              </button>
            ) : null}
          </div>
          <div className="pf-name" style={{ fontSize: 20, fontWeight: 700, marginTop: 14 }}>{titleCaseName(me.name)}</div>
          <div
            className="pf-role"
            style={{ display: 'inline-block', marginTop: 6, padding: '4px 12px', borderRadius: 999, background: rp.bg, color: rp.fg, fontSize: 13, fontWeight: 600 }}
          >
            {rp.label}
          </div>
          <form
            className="km-form"
            data-testid="profile-form"
            style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginTop: 24, textAlign: 'left' }}
            onSubmit={handleSave}
          >
            <div className="pf-row" style={{ display: 'flex', alignItems: 'center', gap: '11px' }}>
              <span aria-hidden>✉</span>
              <span data-testid="profile-email">{me.email}</span>
            </div>
            <div className="pf-row" style={{ display: 'flex', alignItems: 'center', gap: '11px' }}>
              <span aria-hidden>📱</span>
              {editing ? (
                <input
                  id="pf-phone"
                  className="f-in"
                  data-testid="profile-phone-input"
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  disabled={busy}
                  aria-label="No. WhatsApp"
                />
              ) : (
                <span data-testid="profile-phone">{phone || '—'}</span>
              )}
            </div>
            <div className="pf-row" style={{ display: 'flex', alignItems: 'center', gap: '11px' }}>
              <span aria-hidden>📍</span>
              {editing ? (
                <select
                  id="pf-cawangan"
                  className="f-in"
                  data-testid="profile-cawangan-input"
                  value={cawanganInput}
                  onChange={(e) => setCawanganInput(e.target.value)}
                  disabled={busy}
                  aria-label="Cawangan"
                >
                  <option value="">— Pilih Cawangan —</option>
                  {BRANCHES_BY_ZONE.map(([zone, branches]) => (
                    <optgroup key={zone} label={zone}>
                      {branches.map((b) => (
                        <option key={b} value={b}>{b}</option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              ) : (
                <span data-testid="profile-cawangan">{cawangan || '—'}</span>
              )}
            </div>
            {/* Role is intentionally NOT editable here — superadmin manages
                roles via the agent screen (ticket 18), matching legacy which
                never exposes role on the self-edit form. */}
            {editing ? (
              <>
                <button type="submit" className="btn-b" disabled={busy} data-testid="profile-save">
                  {busy ? 'Menyimpan...' : 'Simpan Perubahan'}
                </button>
                <div className="st-reset" style={{ marginTop: 6, textAlign: 'center' }}>
                  <button
                    type="button"
                    className="btn-ghost"
                    data-testid="profile-cancel"
                    onClick={() => {
                      setEditing(false)
                      setError(null)
                      setPhoneInput(phone)
                      setCawanganInput(cawangan)
                    }}
                    disabled={busy}
                  >
                    Batal
                  </button>
                </div>
              </>
            ) : (
              <button
                type="button"
                className="btn-b"
                data-testid="profile-edit"
                onClick={() => setEditing(true)}
                disabled={uploading}
              >
                Kemaskini Profil
              </button>
            )}
            {error ? <div className="lead-form-error" role="alert">{error}</div> : null}
          </form>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
          <div className="card pad">
            <div className="ct">Ringkasan Saya — {MON[month]} {year}</div>
            <div className="pf-sgrid" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '12px', marginTop: '18px' }}>
              <div className="pf-sbox" style={{ background: '#f8fafc', borderRadius: 10, padding: 14, textAlign: 'center' }}>
                <div className="pf-sv" style={{ fontSize: 22, fontWeight: 700 }} data-testid="profile-held">{held}</div>
                <div className="pf-sl" style={{ fontSize: 11, color: '#79869e', marginTop: 2 }}>Lead dipegang</div>
              </div>
              <div className="pf-sbox" style={{ background: '#f8fafc', borderRadius: 10, padding: 14, textAlign: 'center' }}>
                <div className="pf-sv" style={{ fontSize: 22, fontWeight: 700, color: '#16a34a' }} data-testid="profile-closed">{stat.closed}</div>
                <div className="pf-sl" style={{ fontSize: 11, color: '#79869e', marginTop: 2 }}>Close bulan ini</div>
              </div>
              <div className="pf-sbox" style={{ background: '#f8fafc', borderRadius: 10, padding: 14, textAlign: 'center' }}>
                <div className="pf-sv" style={{ fontSize: 22, fontWeight: 700 }} data-testid="profile-sales">{fmtK(stat.sales).replace('RM ', '')}</div>
                <div className="pf-sl" style={{ fontSize: 11, color: '#79869e', marginTop: 2 }}>Jualan bulan ini</div>
              </div>
              <div className="pf-sbox" style={{ background: '#f8fafc', borderRadius: 10, padding: 14, textAlign: 'center' }}>
                <div className="pf-sv" style={{ fontSize: 22, fontWeight: 700 }} data-testid="profile-since">{sejak}</div>
                <div className="pf-sl" style={{ fontSize: 11, color: '#79869e', marginTop: 2 }}>Sertai sejak</div>
              </div>
            </div>
          </div>
          <div className="card pad">
            <div className="ct">Akaun &amp; Sesi</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '18px' }}>
              <div className="sec-row" style={{ display: 'flex', alignItems: 'center', gap: '11px' }}>
                <span aria-hidden>🔐</span>
                <div>
                  <div className="sec-t" style={{ fontWeight: 600 }}>Log masuk Google</div>
                  <div className="sec-s" style={{ color: '#79869e', fontSize: 13 }}>{me.email}</div>
                </div>
              </div>
              <div className="sec-row" style={{ display: 'flex', alignItems: 'center', gap: '11px' }}>
                <span aria-hidden>🕒</span>
                <div>
                  <div className="sec-t" style={{ fontWeight: 600 }}>Log masuk terakhir</div>
                  <div className="sec-s" style={{ color: '#79869e', fontSize: 13 }} data-testid="profile-last-login">
                    {lastLogin ? relTime(lastLogin) : '—'}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        data-testid="profile-photo-file"
        onChange={(e: ChangeEvent<HTMLInputElement>) => {
          const file = e.target.files?.[0]
          if (file) void handlePhotoFile(file)
          e.target.value = ''
        }}
      />

      {toast ? (
        <div className="km-toast" role="status" data-testid="profile-toast">
          {toast}
        </div>
      ) : null}
    </div>
  )
}
