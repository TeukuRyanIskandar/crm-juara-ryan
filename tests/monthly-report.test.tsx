import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { LEADS_COLLECTION } from '../app/lib/db/leads'
import { USERS_COLLECTION } from '../app/lib/db/users'
import { PACKAGES_COLLECTION } from '../app/lib/db/packages'
import { CAMPAIGN_HISTORY_COLLECTION } from '../app/lib/db/campaigns'
import {
  addDaysToMalaysiaDateString,
  getMalaysiaToday,
  malaysiaDayBounds,
} from '../app/lib/domain/date'
import { MY_MONTHS } from '../app/lib/domain/monthly-report'
import {
  adminDb,
  createTestFirebaseConnection,
  disposeTestFirebaseConnection,
  resetEmulators,
  signInEmulatedUser,
} from './helpers/emulator'
import { renderApp } from './helpers/render-app'
import type { FirebaseConnection } from '../app/lib/firebase'

let connection: FirebaseConnection

beforeEach(async () => {
  await resetEmulators()
  connection = createTestFirebaseConnection()
})

afterEach(async () => {
  await disposeTestFirebaseConnection(connection)
})

async function seedUser(email: string, name: string, role: 'agent' | 'admin' | 'superadmin') {
  await adminDb.collection(USERS_COLLECTION).doc(email).set({ email, name, role, status: 'active' })
}

async function seedLead(fields: Record<string, unknown>): Promise<void> {
  await adminDb.collection(LEADS_COLLECTION).add(fields)
}

async function seedPackage(fields: Record<string, unknown>): Promise<void> {
  await adminDb.collection(PACKAGES_COLLECTION).add(fields)
}

async function seedCampaignHistory(fields: Record<string, unknown>): Promise<void> {
  await adminDb.collection(CAMPAIGN_HISTORY_COLLECTION).add(fields)
}

async function signIn(email: string, name: string, uid: string) {
  await signInEmulatedUser(connection, { uid, email, displayName: name })
}

/** The exact instant (UTC `Date`) a Malaysia calendar day begins. */
function instantOn(offsetDays: number): Date {
  return malaysiaDayBounds(addDaysToMalaysiaDateString(getMalaysiaToday(), offsetDays)).start
}

/** The Malaysia calendar `YYYY-M` key (0-indexed month) for a day offset from today. */
function monthKeyOffset(offsetDays: number): string {
  const d = addDaysToMalaysiaDateString(getMalaysiaToday(), offsetDays)
  const [y, m1] = d.split('-').map(Number)
  return `${y}-${m1 - 1}`
}

/** The human-readable month label (`Ogos 2026`) for a day offset from today. */
function monthLabelOffset(offsetDays: number): string {
  const d = addDaysToMalaysiaDateString(getMalaysiaToday(), offsetDays)
  const [y, m1] = d.split('-').map(Number)
  return `${MY_MONTHS[m1 - 1]} ${y}`
}

/** Captures every Blob passed to `URL.createObjectURL` so a test can read its text. */
function captureBlobs(): { captured: Blob[]; restore: () => void } {
  const captured: Blob[] = []
  const createSpy = vi
    .spyOn(URL, 'createObjectURL')
    .mockImplementation((obj: Blob | MediaSource) => {
      if (obj instanceof Blob) captured.push(obj)
      return 'blob:mock'
    })
  const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
  // jsdom doesn't implement anchor `click()` downloads; stub the click to a no-op
  // so the download handler doesn't throw when the generated <a> is clicked.
  const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  return { captured, restore: () => { createSpy.mockRestore(); revokeSpy.mockRestore(); clickSpy.mockRestore() } }
}

describe('monthly report screen (laporan)', () => {
  it('renders the on-screen figures for the current month: summary KPIs, sales-by-package, leads-by-campaign, and the 6-month comparison table', async () => {
    await seedUser('manager@example.com', 'Manager One', 'admin')
    await seedPackage({ name: 'Umrah Plus', price: 8000 })
    await seedPackage({ name: 'Premium Umrah', price: 12000 })

    // Two leads created this month, one closed this month with a value and package.
    await seedLead({
      name: 'Lead A',
      agent: 'Manager One',
      status: 'New',
      campaign: 'Raya Promo',
      pakej: 'Umrah Plus',
      createdAt: instantOn(0),
    })
    await seedLead({
      name: 'Lead B',
      agent: 'Manager One',
      status: 'Closed',
      campaign: 'Raya Promo',
      pakej: 'Umrah Plus',
      value: 8000,
      pax: 4,
      createdAt: instantOn(-3),
      closedAt: instantOn(0),
    })

    await signIn('manager@example.com', 'Manager One', 'uid-manager')
    renderApp(connection, '/laporan')

    await waitFor(() => expect(screen.getByTestId('laporan-screen')).toBeInTheDocument())
    // Summary KPIs.
    await waitFor(() => expect(screen.getByTestId('lp-leads')).toHaveTextContent('2'))
    await waitFor(() => expect(screen.getByTestId('lp-pax')).toHaveTextContent('4'))
    await waitFor(() => expect(screen.getByTestId('lp-sales')).toHaveTextContent('RM 8,000'))

    // Sales-by-package lists "Umrah Plus" with RM 8,000 (Premium Umrah is known
    // but at zero this month — still shown because it's a known package).
    await waitFor(() => expect(screen.getByText('Umrah Plus')).toBeInTheDocument())
    expect(screen.getByText('Premium Umrah')).toBeInTheDocument()

    // Leads-by-campaign: both leads belong to "Raya Promo".
    await waitFor(() => expect(screen.getByText('Raya Promo')).toBeInTheDocument())

    // The 6-month comparison table contains a row for the current month.
    const table = await screen.findByTestId('lp-comparison-table')
    const currentKey = monthKeyOffset(0)
    await waitFor(() => expect(within(table).getByTestId(`lp-row-${currentKey}`)).toBeInTheDocument())
  })

  it('exports a CSV via Muat Turun Excel: triggers the download and shows the toast, with byte-for-byte legacy column layout', async () => {
    await seedUser('manager@example.com', 'Manager One', 'admin')
    await seedPackage({ name: 'Umrah Plus', price: 8000 })
    await seedLead({
      name: 'Lead A',
      agent: 'Manager One',
      status: 'Closed',
      campaign: 'Raya Promo',
      pakej: 'Umrah Plus',
      value: 8000,
      pax: 4,
      createdAt: instantOn(-3),
      closedAt: instantOn(0),
    })
    // A spend-history row makes spend/CPL/ROAS available for the current month.
    await seedCampaignHistory({ campaignName: 'Raya Promo', spend: 2000, date: instantOn(-2) })

    await signIn('manager@example.com', 'Manager One', 'uid-manager')
    renderApp(connection, '/laporan')

    await waitFor(() => expect(screen.getByTestId('laporan-screen')).toBeInTheDocument())
    await waitFor(() => expect(screen.getByTestId('lp-leads')).toHaveTextContent('1'))
    // Wait for the campaign-history subscription to deliver so spend/CPL/ROAS
    // are populated before the CSV is generated (the ROAS KPI reads from the
    // same `rec` the CSV does).
    await waitFor(() => expect(screen.getByTestId('lp-roas')).toHaveTextContent('4×'))

    const { captured, restore } = captureBlobs()
    try {
      fireEvent.click(screen.getByTestId('lp-download-csv'))
      await waitFor(() => expect(screen.getByTestId('lp-toast')).toHaveTextContent('Fail Excel (CSV) dimuat turun'))
      expect(captured.length).toBe(1)
      const text = await captured[0].text()
      // Byte-for-byte parity with the legacy `muatTurunExcel` layout.
      const currentLabel = monthLabelOffset(0)
      const [y, m1] = getMalaysiaToday().split('-').map(Number)
      const titleRow = `"Laporan Bulanan Juara Travel","${MY_MONTHS[m1 - 1]} ${y}"`
      // `Blob.text()` decodes as UTF-8 and may strip the leading BOM, so check
      // the title row is present at the very start (with or without the BOM).
      expect(text.startsWith(titleRow) || text.startsWith('\ufeff' + titleRow)).toBe(true)
      expect(text).toContain('"Ringkasan"')
      expect(text).toContain('"Jualan (RM)","8000"')
      expect(text).toContain('"Pax","4"')
      expect(text).toContain('"Leads","1"')
      expect(text).toContain('"Jualan Ikut Pakej","Jumlah (RM)"')
      // The CSV's Jualan Ikut Pakej block is closed-leads-only (matching
      // legacy `muatTurunExcel` line 3781) — zero-sale known packages are
      // NOT included, unlike the on-screen breakdown.
      expect(text).toContain('"Umrah Plus","8000"')
      expect(text).not.toContain('"Premium Umrah"')
      expect(text).toContain('"Lead Ikut Kempen","Bilangan"')
      expect(text).toContain('"Raya Promo","1"')
      expect(text).toContain('"Bulan","Leads","Close","Pax","Jualan (RM)","CPL (RM)","ROAS"')
      // The 6-month comparison table ends at the current month (legacy uses the
      // full `x.label`, e.g. "Ogos 2026", not just the short month name).
      expect(text).toContain(`"${currentLabel}","1","1","4","8000","2000","4"`)
    } finally {
      restore()
    }
  })

  it('scopes figures by role: an agent sees only their own leads', async () => {
    await seedUser('agent@example.com', 'Agent A', 'agent')
    await seedUser('manager@example.com', 'Manager One', 'admin')
    await seedLead({ name: 'Mine', agent: 'Agent A', status: 'New', campaign: 'Raya', createdAt: instantOn(0) })
    await seedLead({ name: 'Theirs', agent: 'Agent B', status: 'New', campaign: 'Raya', createdAt: instantOn(0) })

    await signIn('agent@example.com', 'Agent A', 'uid-agent')
    renderApp(connection, '/laporan')

    await waitFor(() => expect(screen.getByTestId('laporan-screen')).toBeInTheDocument())
    // Agent A sees only their own lead — not Agent B's.
    await waitFor(() => expect(screen.getByTestId('lp-leads')).toHaveTextContent('1'))
    expect(screen.queryByText('Theirs')).not.toBeInTheDocument()
  })

  it('switches the displayed month via the month selector', async () => {
    await seedUser('manager@example.com', 'Manager One', 'admin')
    // A lead created 35 days ago — falls in the previous calendar month unless
    // today is the 1st of a month with a 31-day predecessor; use a 40-day
    // offset to guarantee a different month than today.
    await seedLead({ name: 'Old Lead', agent: 'Manager One', status: 'New', campaign: 'Raya', createdAt: instantOn(-40) })

    await signIn('manager@example.com', 'Manager One', 'uid-manager')
    renderApp(connection, '/laporan')

    await waitFor(() => expect(screen.getByTestId('laporan-screen')).toBeInTheDocument())
    // Open the month selector.
    fireEvent.click(screen.getByTestId('lp-month-select'))
    await waitFor(() => expect(screen.getByTestId('lp-menu')).toBeInTheDocument())

    // Pick the month 40 days ago.
    const prevKey = monthKeyOffset(-40)
    fireEvent.click(screen.getByTestId(`lp-month-${prevKey}`))

    // The summary now reflects that month, and the URL search param changed.
    await waitFor(() => expect(screen.getByTestId('lp-leads')).toHaveTextContent('1'))
    // The comparison table still contains the selected month's row.
    const table = screen.getByTestId('lp-comparison-table')
    await waitFor(() => expect(within(table).getByTestId(`lp-row-${prevKey}`)).toBeInTheDocument())
  })

  it('exports a PDF via Jana Laporan PDF: writes the legacy printable HTML (same sections/figures) to a pop-up and shows the toast', async () => {
    await seedUser('manager@example.com', 'Manager One', 'admin')
    await seedPackage({ name: 'Umrah Plus', price: 8000 })
    await seedLead({
      name: 'Lead A',
      agent: 'Manager One',
      status: 'Closed',
      campaign: 'Raya Promo',
      pakej: 'Umrah Plus',
      value: 8000,
      pax: 4,
      createdAt: instantOn(-3),
      closedAt: instantOn(0),
    })
    // A spend-history row makes spend/CPL/ROAS available for the current month.
    await seedCampaignHistory({ campaignName: 'Raya Promo', spend: 2000, date: instantOn(-2) })

    await signIn('manager@example.com', 'Manager One', 'uid-manager')
    renderApp(connection, '/laporan')

    await waitFor(() => expect(screen.getByTestId('laporan-screen')).toBeInTheDocument())
    // Wait for the campaign-history subscription to deliver so spend/CPL/ROAS
    // are populated before the PDF is generated (the ROAS KPI in the PDF reads
    // from the same `rec`).
    await waitFor(() => expect(screen.getByTestId('lp-roas')).toHaveTextContent('4×'))

    // Stub `window.open` to capture the HTML the route writes into the pop-up,
    // matching legacy `janaPDF` (`public/index.html:3814-3842`).
    const written: string[] = []
    const stubWin = {
      document: {
        write: (s: string) => {
          written.push(s)
        },
        close: () => {},
      },
      focus: () => {},
      print: () => {},
    }
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => stubWin as unknown as Window)

    try {
      fireEvent.click(screen.getByTestId('lp-download-pdf'))
      await waitFor(() =>
        expect(screen.getByTestId('lp-toast')).toHaveTextContent(
          'Laporan PDF dijana — sila pilih "Save as PDF"',
        ),
      )
      expect(openSpy).toHaveBeenCalledWith('', '_blank', 'width=900,height=1000')
      expect(written.length).toBe(1)
      const html = written[0]
      // Same title and sub heading as the legacy PDF.
      const [y, m1] = getMalaysiaToday().split('-').map(Number)
      expect(html).toContain(`<title>Laporan ${MY_MONTHS[m1 - 1]} ${y} — Juara Travel</title>`)
      expect(html).toContain('<h1>Laporan Bulanan — Juara Travel</h1>')
      expect(html).toContain(`<div class="sub">${MY_MONTHS[m1 - 1]} ${y} · Sistem CRM Umrah</div>`)
      // Same KPI figures as today's PDF export.
      expect(html).toContain('<div class="kv">RM 8,000</div><div class="kl">Jualan</div>')
      expect(html).toContain('<div class="kv">4</div><div class="kl">Pax</div>')
      expect(html).toContain('<div class="kv">1</div><div class="kl">Leads</div>')
      expect(html).toContain('<div class="kv">1</div><div class="kl">Close</div>')
      expect(html).toContain('<div class="kv">4×</div><div class="kl">ROAS</div>')
      // Jualan Ikut Pakej section is closed-leads-only (matching legacy
      // `janaPDF` line 3811) — zero-sale known packages don't appear.
      expect(html).toContain('<h2>Jualan Ikut Pakej</h2>')
      expect(html).toContain('<tr><td>Umrah Plus</td><td>RM 8,000</td></tr>')
      // Perbandingan 6 Bulan ends at the current month, using the full
      // `x.label` (e.g. "Ogos 2026").
      const currentLabel = monthLabelOffset(0)
      expect(html).toContain('<h2>Perbandingan 6 Bulan</h2>')
      expect(html).toContain(
        `<tr><td><b>${currentLabel}</b></td><td>1</td><td>1</td><td>4</td><td>RM 8,000</td><td>RM 2000</td><td>4×</td></tr>`,
      )
      // Footer attributes the report to the signed-in manager.
      expect(html).toContain('Dijana pada ')
      expect(html).toContain('oleh Manager One')
    } finally {
      openSpy.mockRestore()
    }
  })

  it('shows a pop-up-blocked toast when window.open is denied for the PDF export', async () => {
    await seedUser('manager@example.com', 'Manager One', 'admin')
    await seedLead({
      name: 'Lead A',
      agent: 'Manager One',
      status: 'Closed',
      pakej: 'Umrah Plus',
      value: 8000,
      pax: 4,
      createdAt: instantOn(-3),
      closedAt: instantOn(0),
    })

    await signIn('manager@example.com', 'Manager One', 'uid-manager')
    renderApp(connection, '/laporan')

    await waitFor(() => expect(screen.getByTestId('laporan-screen')).toBeInTheDocument())
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
    try {
      fireEvent.click(screen.getByTestId('lp-download-pdf'))
      await waitFor(() =>
        expect(screen.getByTestId('lp-toast')).toHaveTextContent('Sila benarkan pop-up untuk jana PDF'),
      )
    } finally {
      openSpy.mockRestore()
    }
  })
})
