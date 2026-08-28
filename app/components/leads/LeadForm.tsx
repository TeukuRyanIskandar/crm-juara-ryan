import { useEffect, useMemo, useState, type FormEvent } from 'react'
import type { Firestore } from 'firebase/firestore'
import type { AppUser } from '../../lib/auth/auth-context'
import { addLead, updateLead, type LeadInput, type LeadRecord } from '../../lib/db/leads'
import type { PackageRecord } from '../../lib/db/packages'
import { STATES } from '../../lib/domain/geography'
import { LEAD_STATUSES, isLeadStatus, type LeadStatus } from '../../lib/domain/lead-status'
import { calculatePackagePrice, ROOM_CODES, type PricingPackage, type RoomCode, type RoomMixEntry } from '../../lib/domain/pricing'
import {
  allocateAllToB4,
  adjustRoomMixForNewTotal,
  bilikDetailToRoomMix,
  isRoomMixFullyAllocated,
  roomMixToBilikDetail,
  totalRoomMixPax,
  type RoomMix,
} from '../../lib/domain/room-mix'
import { nextAgentForState, type AssignableLead, type StateAssignments } from '../../lib/domain/assignment'
import { titleCaseName } from '../../lib/domain/agents'
import { normalizePhoneMY } from '../../lib/domain/phone'
import { getMalaysiaToday } from '../../lib/domain/date'
import { isManager } from '../../lib/domain/roles'

/** Sentinel for "assign whoever is next in the round-robin for this state" — matches the legacy form's `__AUTO__` (`public/index.html:1677`). */
export const AUTO_ASSIGN = '__AUTO__'

const ROOM_LABELS: Record<RoomCode, string> = {
  b4: 'Bilik ber-4',
  b3: 'Bilik ber-3',
  b2: 'Bilik ber-2',
}

export interface LeadFormProps {
  db: Firestore
  currentUser: AppUser
  agentNames: readonly string[]
  packages: readonly PackageRecord[]
  campaignNames: readonly string[]
  assignments: StateAssignments | null
  leads: readonly AssignableLead[]
  /** When editing an existing lead, the record it's edited from — determines whether the form creates or patches. */
  lead?: LeadRecord
  onSaved: () => void
}

/**
 * Picks the agent a saved lead is written with — matching the legacy form's
 * `pickAgent` (`public/index.html:1676-1679`): an explicit selection passes
 * through, `AUTO_ASSIGN` resolves via the state round-robin, falling back to
 * the first active agent if the state has no covering pool at all.
 */
function resolveAgent(
  selected: string,
  negeri: string,
  agentNames: readonly string[],
  assignments: StateAssignments | null,
  leads: readonly AssignableLead[],
): string {
  if (selected !== AUTO_ASSIGN) return selected
  return nextAgentForState(agentNames, assignments, negeri, leads) || agentNames[0] || ''
}

export function LeadForm({ db, currentUser, agentNames, packages, campaignNames, assignments, leads, lead, onSaved }: LeadFormProps) {
  const canAssign = isManager(currentUser.role)

  const initialPax = lead ? Math.max(1, parseInt(String(lead.pax), 10) || 1) : 1
  const initialBilikDetail = lead && Array.isArray(lead.bilikDetail) ? (lead.bilikDetail as RoomMixEntry[]) : undefined

  const [name, setName] = useState(lead ? String(lead.name ?? '') : '')
  const [phone, setPhone] = useState(lead ? String(lead.phone ?? '') : '')
  const [negeri, setNegeri] = useState<string>(lead ? String(lead.negeri ?? STATES[0]) : STATES[0])
  const [pakej, setPakej] = useState(lead ? String(lead.pakej ?? '') : '')
  const [pax, setPax] = useState(initialPax)
  const [cutiSekolah, setCutiSekolah] = useState(lead ? !!lead.cutiSekolah : false)
  const [roomMix, setRoomMix] = useState<RoomMix>(() =>
    initialBilikDetail && initialBilikDetail.length ? bilikDetailToRoomMix(initialBilikDetail) : allocateAllToB4(initialPax),
  )
  const [tarikh, setTarikh] = useState(lead ? String(lead.tarikh ?? '') : '')
  const [campaign, setCampaign] = useState(lead ? String(lead.campaign ?? '') : '')
  const [agent, setAgent] = useState(lead ? String(lead.agent ?? '') : canAssign ? AUTO_ASSIGN : currentUser.name)
  const [status, setStatus] = useState<LeadStatus>(lead && isLeadStatus(lead.status) ? lead.status : 'New')
  const [value, setValue] = useState(lead ? Math.max(0, parseFloat(String(lead.value)) || 0) : 0)
  const [valueTouched, setValueTouched] = useState(lead ? !!(parseFloat(String(lead.value)) || 0) : false)
  const [notes, setNotes] = useState(lead ? String(lead.notes ?? '') : '')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!pakej && packages.length) setPakej(String(packages[0].name ?? ''))
  }, [packages, pakej])

  const selectedPackage: PricingPackage | null = useMemo(
    () => packages.find((p) => String(p.name ?? '') === pakej) ?? null,
    [packages, pakej],
  )

  useEffect(() => {
    if (valueTouched) return
    setValue(calculatePackagePrice(selectedPackage, roomMixToBilikDetail(roomMix), cutiSekolah))
  }, [valueTouched, selectedPackage, roomMix, cutiSekolah])

  const allocated = totalRoomMixPax(roomMix)
  const fullyAllocated = isRoomMixFullyAllocated(roomMix, pax)

  function handlePaxChange(raw: string) {
    const newTotal = Math.max(1, parseInt(raw, 10) || 1)
    setRoomMix((prev) => adjustRoomMixForNewTotal(prev, pax, newTotal))
    setPax(newTotal)
    setValueTouched(false)
  }

  function handleRoomPaxChange(code: RoomCode, raw: string) {
    const roomPax = Math.max(0, parseInt(raw, 10) || 0)
    setRoomMix((prev) => ({ ...prev, [code]: roomPax }))
    setValueTouched(false)
  }

  function handleAgihSemuaB4() {
    setRoomMix(allocateAllToB4(pax))
    setValueTouched(false)
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setError(null)

    const trimmedName = name.trim()
    if (trimmedName.length < 3) {
      setError('Sila isi nama penuh pelanggan')
      return
    }

    const trimmedPhone = phone.trim()
    if (normalizePhoneMY(trimmedPhone).length < 10) {
      setError('Nombor telefon tidak lengkap')
      return
    }

    if (!fullyAllocated) {
      setError(`Agihan bilik mesti sama dengan jumlah pax. Sekarang ${allocated} daripada ${pax} pax.`)
      return
    }

    const resolvedAgent = resolveAgent(agent, negeri, agentNames, assignments, leads)
    if (!resolvedAgent) {
      setError('Tiada agent aktif tersedia buat masa ini. Sila cuba sebentar lagi.')
      return
    }

    setSubmitting(true)
    const now = new Date().toISOString()

    // `null` (no previous status, i.e. this is a new lead) behaves like any
    // non-'Closed' previous status below: `closedAt` still gets stamped.
    const previousStatus: LeadStatus | null = lead ? (isLeadStatus(lead.status) ? lead.status : 'New') : null

    const data: LeadInput = {
      name: trimmedName,
      phone: trimmedPhone,
      negeri,
      pakej,
      pax,
      tarikh: tarikh.trim() || 'Belum pasti',
      campaign: campaign || '',
      agent: resolvedAgent,
      status,
      value: Math.max(0, value),
      notes: notes || '',
      cutiSekolah,
      bilikDetail: roomMixToBilikDetail(roomMix),
      updatedAt: now,
      // Matches legacy `saveLead` (`public/index.html:3330-3357`): a new lead's log
      // starts with "Lead dicipta"; an edit appends to the existing log, naming the
      // status transition when one happened, else a generic "updated" entry.
      activityLog: lead
        ? [
            ...(Array.isArray(lead.activityLog) ? lead.activityLog : []),
            { t: now, by: currentUser.name, act: previousStatus !== status ? `Status → ${status}` : 'Lead dikemaskini' },
          ]
        : [{ t: now, by: currentUser.name, act: 'Lead dicipta' }],
    }
    // `closedAt` is stamped only the moment a lead newly becomes Closed, never rewritten on a later edit.
    if (status === 'Closed' && previousStatus !== 'Closed') data.closedAt = now
    if (!lead) {
      data.createdAt = now
      data.date = getMalaysiaToday()
    }

    try {
      if (lead) {
        await updateLead(db, lead._id, data)
      } else {
        await addLead(db, data)
      }
      onSaved()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ralat tidak diketahui.')
      setSubmitting(false)
    }
  }

  return (
    <form className="lead-form" data-testid="lead-form" onSubmit={handleSubmit}>
      <div className="f-grid">
        <div className="f-row">
          <label className="f-lb" htmlFor="lf-name">
            Nama penuh
          </label>
          <input className="f-in" id="lf-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="cth: Rohani Ismail" />
        </div>
        <div className="f-row">
          <label className="f-lb" htmlFor="lf-phone">
            Telefon
          </label>
          <input className="f-in" id="lf-phone" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="cth: 0123456789" />
        </div>
      </div>

      <div className="f-grid">
        <div className="f-row">
          <label className="f-lb" htmlFor="lf-negeri">
            Negeri
          </label>
          <select className="f-in" id="lf-negeri" value={negeri} onChange={(e) => setNegeri(e.target.value)}>
            {STATES.map((state) => (
              <option key={state} value={state}>
                {state}
              </option>
            ))}
          </select>
        </div>
        <div className="f-row">
          <label className="f-lb" htmlFor="lf-pakej">
            Pakej
          </label>
          <select
            className="f-in"
            id="lf-pakej"
            value={pakej}
            onChange={(e) => {
              setPakej(e.target.value)
              setValueTouched(false)
            }}
          >
            {packages.map((p) => (
              <option key={p._id} value={String(p.name ?? '')}>
                {String(p.name ?? '')}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="f-grid">
        <div className="f-row">
          <label className="f-lb" htmlFor="lf-pax">
            Jumlah pax
          </label>
          <input
            className="f-in"
            id="lf-pax"
            type="number"
            min={1}
            max={60}
            value={pax}
            onChange={(e) => handlePaxChange(e.target.value)}
          />
        </div>
        <div className="f-row">
          <label className="adv-check">
            <input
              type="checkbox"
              id="lf-cs"
              checked={cutiSekolah}
              onChange={(e) => {
                setCutiSekolah(e.target.checked)
                setValueTouched(false)
              }}
            />
            Cuti sekolah (+RM 750/pax)
          </label>
        </div>
      </div>

      <div className="f-row">
        <div className="f-lb">Agihan pax mengikut jenis bilik</div>
        <div className="room-alloc-card">
          {ROOM_CODES.map((code) => (
            <div className="room-alloc-row" key={code}>
              <div className="room-name">{ROOM_LABELS[code]}</div>
              <label className="room-pax-wrap">
                <input
                  className="f-in"
                  aria-label={`${ROOM_LABELS[code]} pax`}
                  type="number"
                  min={0}
                  max={60}
                  value={roomMix[code]}
                  onChange={(e) => handleRoomPaxChange(code, e.target.value)}
                />
                <span className="room-pax-label">pax</span>
              </label>
            </div>
          ))}
          <div className="room-alloc-ft">
            <div className={`room-alloc-status${fullyAllocated ? ' ok' : allocated < pax ? ' warn' : ' bad'}`}>
              {allocated} daripada {pax} pax telah diagih{fullyAllocated ? ' · Lengkap' : ''}
            </div>
            <button type="button" className="room-fill-btn" onClick={handleAgihSemuaB4}>
              Agih semua ke bilik ber-4
            </button>
          </div>
        </div>
      </div>

      <div className="f-grid">
        <div className="f-row">
          <label className="f-lb" htmlFor="lf-tarikh">
            Tarikh berlepas (anggaran)
          </label>
          <input
            className="f-in"
            id="lf-tarikh"
            value={tarikh}
            onChange={(e) => setTarikh(e.target.value)}
            placeholder="cth: September 2026 / Belum pasti"
          />
        </div>
        <div className="f-row">
          <label className="f-lb" htmlFor="lf-camp">
            Kempen
          </label>
          <select className="f-in" id="lf-camp" value={campaign} onChange={(e) => setCampaign(e.target.value)}>
            <option value="">— Tiada —</option>
            {campaignNames.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="f-grid">
        <div className="f-row">
          <label className="f-lb" htmlFor="lf-agent">
            Agent
          </label>
          {canAssign ? (
            <select className="f-in" id="lf-agent" value={agent} onChange={(e) => setAgent(e.target.value)}>
              <option value={AUTO_ASSIGN}>Auto ikut negeri</option>
              {agentNames.map((n) => (
                <option key={n} value={n}>
                  {titleCaseName(n)}
                </option>
              ))}
            </select>
          ) : (
            <input className="f-in" id="lf-agent" value={titleCaseName(currentUser.name)} disabled />
          )}
        </div>
        <div className="f-row">
          <label className="f-lb" htmlFor="lf-status">
            Status
          </label>
          <select className="f-in" id="lf-status" value={status} onChange={(e) => setStatus(e.target.value as LeadStatus)}>
            {LEAD_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="f-grid">
        <div className="f-row">
          <label className="f-lb" htmlFor="lf-value">
            Nilai (RM)
          </label>
          <input
            className="f-in"
            id="lf-value"
            type="number"
            min={0}
            step={10}
            value={value}
            onChange={(e) => {
              setValue(Math.max(0, parseFloat(e.target.value) || 0))
              setValueTouched(true)
            }}
          />
        </div>
        <div className="f-row">
          <label className="f-lb" htmlFor="lf-notes">
            Nota
          </label>
          <input className="f-in" id="lf-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Catatan ringkas…" />
        </div>
      </div>

      {error ? (
        <div className="lead-form-error" role="alert">
          {error}
        </div>
      ) : null}

      <div className="lead-form-ft">
        <button type="submit" className="btn-b" disabled={submitting}>
          Simpan Lead
        </button>
      </div>
    </form>
  )
}
