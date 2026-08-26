import { createFileRoute } from '@tanstack/react-router'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useAuth } from '../../lib/auth/auth-context'
import { useDoc } from '../../lib/hooks/use-doc'
import {
  saveTargets,
  subscribeToPackageAssignments,
  subscribeToTargets,
  type ConfigInput,
} from '../../lib/db/config'
import { firebaseConfig } from '../../lib/firebase-config'
import { buildAppsScript } from '../../lib/domain/appsscript'
import { isSuperadmin } from '../../lib/domain/roles'
import { formatRM } from '../../lib/format'

export const Route = createFileRoute('/_authenticated/settings')({
  component: SettingsRoute,
})

const TARGET_DEFAULTS = { pax: 101, leads: 2040, sales: 500000, spend: 11700 }

type TargetFields = { pax: number; leads: number; sales: number; spend: number }

function coerceTargets(input: ConfigInput | null): TargetFields {
  const merged = { ...TARGET_DEFAULTS, ...(input ?? {}) }
  return {
    pax: parseInt(String(merged.pax), 10) || 0,
    leads: parseInt(String(merged.leads), 10) || 0,
    sales: parseFloat(String(merged.sales)) || 0,
    spend: parseFloat(String(merged.spend)) || 0,
  }
}

function SettingsRoute() {
  const auth = useAuth()
  const { firebase } = Route.useRouteContext()

  const targetsDoc = useDoc<ConfigInput>(firebase.db, subscribeToTargets)
  const packageAssignmentsDoc = useDoc<ConfigInput>(firebase.db, subscribeToPackageAssignments)

  const user = auth.status === 'authenticated' ? auth.user : null
  const canEdit = isSuperadmin(user?.role ?? 'agent')

  const targets = useMemo(() => coerceTargets(targetsDoc), [targetsDoc])

  const [pax, setPax] = useState(String(targets.pax))
  const [leads, setLeads] = useState(String(targets.leads))
  const [sales, setSales] = useState(String(targets.sales))
  const [spend, setSpend] = useState(String(targets.spend))

  // Re-seed the local inputs whenever the subscribed targets change (e.g.
  // another admin edited them, or the doc just landed after first render).
  useEffect(() => {
    setPax(String(targets.pax))
    setLeads(String(targets.leads))
    setSales(String(targets.sales))
    setSpend(String(targets.spend))
  }, [targets.pax, targets.leads, targets.sales, targets.spend])

  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)

  useEffect(() => {
    if (!toast) return
    const id = setTimeout(() => setToast(null), 3000)
    return () => clearTimeout(id)
  }, [toast])

  const packageAssignments = useMemo(() => {
    const doc = packageAssignmentsDoc ?? {}
    const out: Record<string, readonly string[]> = {}
    for (const [key, value] of Object.entries(doc)) {
      if (Array.isArray(value)) {
        out[key] = value.filter((v): v is string => typeof v === 'string')
      }
    }
    return out
  }, [packageAssignmentsDoc])

  const script = useMemo(
    () => buildAppsScript(firebaseConfig.projectId, packageAssignments),
    [packageAssignments],
  )

  async function handleSave(e: FormEvent) {
    e.preventDefault()
    if (!canEdit) {
      setToast('Hanya Super Admin boleh ubah settings.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await saveTargets(firebase.db, {
        pax: parseInt(pax, 10) || targets.pax,
        leads: parseInt(leads, 10) || targets.leads,
        sales: parseFloat(sales) || targets.sales,
        spend: parseFloat(spend) || targets.spend,
      })
      setToast('Sasaran disimpan.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ralat tidak diketahui.')
    } finally {
      setBusy(false)
    }
  }

  async function handleCopyScript() {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(script)
        setToast('Skrip disalin.')
      } else {
        setToast('Gagal menyalin.')
      }
    } catch {
      setToast('Gagal menyalin.')
    }
  }

  return (
    <div className="wrap settings-screen" data-testid="settings-screen">
      <div className="st-grid">
        <div className="card pad">
          <div style={{ display: 'flex', alignItems: 'center', gap: '13px' }}>
            <div className="st-ic" style={{ background: '#e8f0ff' }}>🎯</div>
            <div>
              <div className="st-t">Sasaran Bulanan</div>
              <div className="st-s">
                Digunakan pada dashboard{canEdit ? '' : ' · hanya Super Admin boleh ubah'}
              </div>
            </div>
          </div>
          <form
            className="km-form"
            data-testid="settings-targets-form"
            style={{ display: 'flex', flexDirection: 'column', gap: '16px', marginTop: '20px' }}
            onSubmit={handleSave}
          >
            <div>
              <label className="in-lb" htmlFor="st-pax">Sasaran pax</label>
              <input
                className="in-box"
                id="st-pax"
                type="number"
                min={0}
                value={pax}
                disabled={!canEdit || busy}
                onChange={(e) => setPax(e.target.value)}
              />
            </div>
            <div>
              <label className="in-lb" htmlFor="st-leads">Sasaran leads</label>
              <input
                className="in-box"
                id="st-leads"
                type="number"
                min={0}
                value={leads}
                disabled={!canEdit || busy}
                onChange={(e) => setLeads(e.target.value)}
              />
            </div>
            <div>
              <label className="in-lb" htmlFor="st-sales">Sasaran jualan (RM)</label>
              <input
                className="in-box"
                id="st-sales"
                type="number"
                min={0}
                step="100"
                value={sales}
                disabled={!canEdit || busy}
                onChange={(e) => setSales(e.target.value)}
              />
            </div>
            <div>
              <label className="in-lb" htmlFor="st-spend">Bajet iklan (RM)</label>
              <input
                className="in-box"
                id="st-spend"
                type="number"
                min={0}
                step="100"
                value={spend}
                disabled={!canEdit || busy}
                onChange={(e) => setSpend(e.target.value)}
              />
            </div>
            {canEdit ? (
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                <button type="submit" className="btn-b" disabled={busy} data-testid="settings-targets-save">
                  {busy ? 'Menyimpan...' : 'Simpan Sasaran'}
                </button>
              </div>
            ) : null}
            {error ? <div className="lead-form-error" role="alert">{error}</div> : null}
          </form>
          <div style={{ marginTop: '8px', color: '#79869e', fontSize: '12px' }}>
            Kini: {targets.pax} pax · {targets.leads} leads · {formatRM(targets.sales)} jualan · {formatRM(targets.spend)} bajet
          </div>
        </div>

        <div className="card pad">
          <div style={{ display: 'flex', alignItems: 'center', gap: '13px' }}>
            <div className="st-ic" style={{ background: '#f0e9ff' }}>🧭</div>
            <div>
              <div className="st-t">Pengagihan Lead</div>
              <div className="st-s">Cara lead baharu diberi kepada agent</div>
            </div>
          </div>
          <div className="rd on" style={{ marginTop: '20px' }}>
            <div className="rd-ring"><div className="rd-dot" /></div>
            <div>
              <div className="rd-t">Auto ikut negeri (round robin)</div>
              <div className="rd-s">
                Lead diagih bergilir kepada agent yang menjaga negeri pelanggan. Tetapkan negeri setiap agent di halaman{' '}
                <b style={{ color: '#1d4ed8' }}>Agent → Agihan Negeri</b>.
              </div>
            </div>
          </div>
          <div className="rd" style={{ marginTop: '12px' }}>
            <div className="rd-ring"><div className="rd-dot" /></div>
            <div>
              <div className="rd-t">Pilihan manual</div>
              <div className="rd-s">Semasa tambah lead, anda masih boleh pilih agent tertentu dan bukannya auto.</div>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '13px', marginTop: '24px' }}>
            <div className="st-ic" style={{ background: '#e7f6ec' }}>💬</div>
            <div>
              <div className="st-t">Skrip WhatsApp</div>
              <div className="st-s">
                Mesej intro &amp; follow-up dijana automatik dari data lead (nama, pakej, pax, tarikh) — tekan butang hijau pada mana-mana lead.
              </div>
            </div>
          </div>
        </div>

        <div className="card pad">
          <div style={{ display: 'flex', alignItems: 'center', gap: '13px' }}>
            <div className="st-ic" style={{ background: '#fdf0e0' }}>🔗</div>
            <div>
              <div className="st-t">Sambungan Borang (Apps Script)</div>
              <div className="st-s">Salin dan tampal ke Google Apps Script untuk auto-masuk lead dari borang iklan</div>
            </div>
          </div>
          <pre className="code-box" data-testid="settings-appsscript-code" style={{ marginTop: '18px', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
            {script}
          </pre>
          <button
            type="button"
            className="btn-o"
            style={{ marginTop: '14px' }}
            data-testid="settings-copy-script"
            onClick={handleCopyScript}
          >
            Salin Skrip
          </button>
        </div>
      </div>

      {toast ? (
        <div className="km-toast" role="status" data-testid="settings-toast">
          {toast}
        </div>
      ) : null}
    </div>
  )
}
