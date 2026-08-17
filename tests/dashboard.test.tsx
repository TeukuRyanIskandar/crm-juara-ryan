import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { LEADS_COLLECTION } from '../app/lib/db/leads'
import { USERS_COLLECTION } from '../app/lib/db/users'
import { CAMPAIGNS_COLLECTION, CAMPAIGN_HISTORY_COLLECTION } from '../app/lib/db/campaigns'
import {
  addDaysToMalaysiaDateString,
  getMalaysiaToday,
  malaysiaDayBounds,
} from '../app/lib/domain/date'
import { previousDashboardRange, resolveDashboardRange } from '../app/lib/domain/dashboard-range'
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

async function seedCampaignHistory(fields: Record<string, unknown>): Promise<void> {
  await adminDb.collection(CAMPAIGN_HISTORY_COLLECTION).add(fields)
}

async function seedCampaign(fields: Record<string, unknown>): Promise<void> {
  await adminDb.collection(CAMPAIGNS_COLLECTION).add(fields)
}

async function signIn(email: string, name: string, uid: string) {
  await signInEmulatedUser(connection, { uid, email, displayName: name })
}

/** The exact instant (UTC `Date`) a Malaysia calendar day begins — the boundary `instantWithinDashboardRange` tests against. */
function instantOn(offsetDays: number): Date {
  return malaysiaDayBounds(addDaysToMalaysiaDateString(getMalaysiaToday(), offsetDays)).start
}

/** A URL for the dashboard's custom preset covering exactly `start`..`end`. */
function customRangeUrl(start: string, end: string): string {
  return `/?preset=custom&start=${start}&end=${end}`
}

function selectPreset(preset: string) {
  fireEvent.change(screen.getByTestId('dash-preset'), { target: { value: preset } })
}

describe('dashboard date-range presets', () => {
  it('counts the leads that fall inside each preset range', async () => {
    await seedUser('manager@example.com', 'Manager One', 'admin')
    await seedLead({ name: 'Today Lead', agent: 'Manager One', status: 'New', createdAt: instantOn(0) })
    await seedLead({ name: 'Yesterday Lead', agent: 'Manager One', status: 'New', createdAt: instantOn(-1) })
    await seedLead({ name: 'Minus Two Lead', agent: 'Manager One', status: 'New', createdAt: instantOn(-2) })
    await seedLead({ name: 'Minus Six Lead', agent: 'Manager One', status: 'New', createdAt: instantOn(-6) })
    await seedLead({ name: 'Minus TwentyNine Lead', agent: 'Manager One', status: 'New', createdAt: instantOn(-29) })

    await signIn('manager@example.com', 'Manager One', 'uid-manager-1')
    renderApp(connection, '/')

    await waitFor(() => expect(screen.getByTestId('dashboard-screen')).toBeInTheDocument())

    const cases: Array<[string, string]> = [
      ['today', '1'],
      ['yesterday', '1'],
      ['last3', '3'],
      ['last7', '4'],
      ['last30', '5'],
    ]
    for (const [preset, expected] of cases) {
      selectPreset(preset)
      await waitFor(() => expect(screen.getByTestId('kpi-leads-value')).toHaveTextContent(expected))
    }
  })

  it('resolves the month and prevmonth presets to the current and previous Malaysia months', async () => {
    await seedUser('manager@example.com', 'Manager One', 'admin')
    await seedLead({ name: 'This Month Lead', agent: 'Manager One', status: 'New', createdAt: instantOn(0) })
    const prevMonthStart = previousDashboardRange(resolveDashboardRange({ preset: 'month' }, new Date())).start
    await seedLead({
      name: 'Last Month Lead',
      agent: 'Manager One',
      status: 'New',
      createdAt: malaysiaDayBounds(prevMonthStart).start,
    })

    await signIn('manager@example.com', 'Manager One', 'uid-manager-2')
    renderApp(connection, '/')

    await waitFor(() => expect(screen.getByTestId('kpi-leads-value')).toHaveTextContent('1'))
    expect(screen.getByTestId('dash-range-label')).toHaveTextContent(
      resolveDashboardRange({ preset: 'month' }, new Date()).label,
    )

    selectPreset('prevmonth')
    await waitFor(() => expect(screen.getByTestId('kpi-leads-value')).toHaveTextContent('1'))
  })
})

describe('dashboard period-over-period comparison', () => {
  it('compares the current range against the immediately preceding same-length range', async () => {
    await seedUser('manager@example.com', 'Manager One', 'admin')
    await seedLead({ name: 'One Today', agent: 'Manager One', status: 'New', createdAt: instantOn(0) })
    await seedLead({ name: 'Prev One', agent: 'Manager One', status: 'New', createdAt: instantOn(-1) })
    await seedLead({ name: 'Prev Two', agent: 'Manager One', status: 'New', createdAt: instantOn(-1) })
    await seedLead({ name: 'Prev Three', agent: 'Manager One', status: 'New', createdAt: instantOn(-1) })
    await seedLead({ name: 'PrevPrev One', agent: 'Manager One', status: 'New', createdAt: instantOn(-2) })
    await seedLead({ name: 'PrevPrev Two', agent: 'Manager One', status: 'New', createdAt: instantOn(-2) })

    const today = getMalaysiaToday()
    const yesterday = addDaysToMalaysiaDateString(today, -1)

    await signIn('manager@example.com', 'Manager One', 'uid-manager-3')
    renderApp(connection, customRangeUrl(today, today))

    // [today] has 1 lead vs [yesterday]'s 3 → (1-3)/3 ≈ -67%
    await waitFor(() => expect(screen.getByTestId('kpi-leads-value')).toHaveTextContent('1'))
    const leadsCard = screen.getByTestId('kpi-leads')
    expect(within(leadsCard).getByTestId('growth-negative')).toHaveTextContent('67%')

    // Narrow the custom range to [yesterday]: 3 leads vs [-2]'s 2 → +50%
    fireEvent.change(screen.getByTestId('dash-start'), { target: { value: yesterday } })
    // Let the first navigation flush (range becomes [yesterday, today]) before
    // moving the end boundary, so the second update builds on it.
    await waitFor(() => expect(screen.getByTestId('dash-start')).toHaveValue(yesterday))
    fireEvent.change(screen.getByTestId('dash-end'), { target: { value: yesterday } })
    await waitFor(() => expect(screen.getByTestId('kpi-leads-value')).toHaveTextContent('3'))
    expect(within(screen.getByTestId('kpi-leads')).getByTestId('growth-positive')).toHaveTextContent('50%')
  })
})

describe('dashboard zone rollup', () => {
  it('totals closed-lead value by zone, descending, excluding soft-deleted and non-closed leads', async () => {
    await seedUser('manager@example.com', 'Manager One', 'admin')
    await seedLead({
      name: 'Selangor Deal',
      agent: 'Manager One',
      status: 'Closed',
      value: 2000,
      negeri: 'Selangor',
      createdAt: instantOn(0),
      closedAt: instantOn(0),
    })
    await seedLead({
      name: 'KL Deal',
      agent: 'Manager One',
      status: 'Closed',
      value: 1000,
      negeri: 'W.P. Kuala Lumpur',
      createdAt: instantOn(0),
      closedAt: instantOn(0),
    })
    await seedLead({
      name: 'Johor Deal',
      agent: 'Manager One',
      status: 'Closed',
      value: 1500,
      negeri: 'Johor',
      createdAt: instantOn(0),
      closedAt: instantOn(0),
    })
    await seedLead({
      name: 'Trashed Deal',
      agent: 'Manager One',
      status: 'Closed',
      value: 9999,
      negeri: 'Johor',
      deleted: true,
      createdAt: instantOn(0),
      closedAt: instantOn(0),
    })
    await seedLead({
      name: 'Still Open',
      agent: 'Manager One',
      status: 'New',
      value: 9999,
      negeri: 'Selangor',
      createdAt: instantOn(0),
    })

    const today = getMalaysiaToday()
    await signIn('manager@example.com', 'Manager One', 'uid-manager-4')
    renderApp(connection, customRangeUrl(today, today))

    await waitFor(() =>
      expect(screen.getByTestId('zone-card').querySelector('.zone2-total')).toHaveTextContent('RM 4,500'),
    )
    expect(screen.getByTestId('kpi-sales-value')).toHaveTextContent('RM 4,500')

    const tengah = screen.getByTestId('zone-Tengah')
    expect(within(tengah).getByText('RM 3,000')).toBeInTheDocument()
    expect(within(tengah).getByText('67% daripada jualan')).toBeInTheDocument()

    const selatan = screen.getByTestId('zone-Selatan')
    expect(within(selatan).getByText('RM 1,500')).toBeInTheDocument()
    expect(within(selatan).getByText('33% daripada jualan')).toBeInTheDocument()
  })
})

describe('dashboard spend/CPL/ROAS availability', () => {
  it('renders spend/CPL/ROAS unavailable with the warning when a range has no real spend records', async () => {
    await seedUser('manager@example.com', 'Manager One', 'admin')
    await seedLead({ name: 'Lead', agent: 'Manager One', status: 'New', createdAt: instantOn(0) })

    const today = getMalaysiaToday()
    await signIn('manager@example.com', 'Manager One', 'uid-manager-5')
    renderApp(connection, customRangeUrl(today, today))

    await waitFor(() => expect(screen.getByTestId('kpi-spend-value')).toHaveTextContent('—'))
    expect(screen.getByTestId('kpi-cpl-value')).toHaveTextContent('—')
    expect(screen.getByTestId('kpi-roas-value')).toHaveTextContent('—')
    expect(screen.getByTestId('spend-warning')).toBeInTheDocument()
    expect(within(screen.getByTestId('kpi-spend')).getByText('Tiada rekod spend sebenar untuk tempoh ini')).toBeInTheDocument()
  })

  it('uses dated campaign-history rows when any exist inside the range, hiding the warning', async () => {
    await seedUser('manager@example.com', 'Manager One', 'admin')
    await seedLead({
      name: 'Closed Deal',
      agent: 'Manager One',
      status: 'Closed',
      value: 4500,
      createdAt: instantOn(0),
      closedAt: instantOn(0),
    })
    await seedCampaignHistory({ date: instantOn(0), spend: 1000, campaignName: 'Kempen A' })
    await seedCampaignHistory({ date: instantOn(0), spend: 2000, campaignName: 'Kempen B' })

    const today = getMalaysiaToday()
    await signIn('manager@example.com', 'Manager One', 'uid-manager-6')
    renderApp(connection, customRangeUrl(today, today))

    await waitFor(() => expect(screen.getByTestId('kpi-spend-value')).toHaveTextContent('RM 3,000'))
    expect(screen.getByTestId('kpi-cpl-value')).toHaveTextContent('RM 3000')
    expect(screen.getByTestId('kpi-roas-value')).toHaveTextContent('1.5×')
    expect(screen.queryByTestId('spend-warning')).not.toBeInTheDocument()
    expect(within(screen.getByTestId('kpi-spend')).getByText('Rekod spend sebenar mengikut tarikh · RM 3,000')).toBeInTheDocument()
  })

  it('falls back to campaign spend for the current-month-to-date range only when no history rows exist', async () => {
    await seedUser('manager@example.com', 'Manager One', 'admin')
    await seedCampaign({ name: 'Kempen A', spend: 5000 })
    await seedLead({ name: 'Lead', agent: 'Manager One', status: 'New', createdAt: instantOn(0) })

    await signIn('manager@example.com', 'Manager One', 'uid-manager-7')
    renderApp(connection, '/')

    await waitFor(() => expect(screen.getByTestId('kpi-spend-value')).toHaveTextContent('RM 5,000'))
    expect(screen.getByTestId('kpi-cpl-value')).toHaveTextContent('RM 5000')
    expect(screen.getByTestId('kpi-roas-value')).toHaveTextContent('0×')
    expect(screen.queryByTestId('spend-warning')).not.toBeInTheDocument()
    expect(within(screen.getByTestId('kpi-spend')).getByText('Spend sebenar bulan semasa · RM 5,000')).toBeInTheDocument()
  })
})

describe('dashboard role scoping', () => {
  it('an agent only sees their own leads in every dashboard figure', async () => {
    await seedUser('agent-a@example.com', 'Agent A', 'agent')
    await seedUser('agent-b@example.com', 'Agent B', 'agent')
    await seedLead({ name: 'A Lead', agent: 'Agent A', status: 'New', createdAt: instantOn(0) })
    await seedLead({
      name: 'A Closed',
      agent: 'Agent A',
      status: 'Closed',
      value: 1000,
      createdAt: instantOn(0),
      closedAt: instantOn(0),
    })
    await seedLead({ name: 'B Lead', agent: 'Agent B', status: 'New', createdAt: instantOn(0) })
    await seedLead({
      name: 'B Closed',
      agent: 'Agent B',
      status: 'Closed',
      value: 5000,
      createdAt: instantOn(0),
      closedAt: instantOn(0),
    })

    const today = getMalaysiaToday()
    await signIn('agent-a@example.com', 'Agent A', 'uid-agent-a')
    renderApp(connection, customRangeUrl(today, today))

    await waitFor(() => expect(screen.getByTestId('kpi-leads-value')).toHaveTextContent('2'))
    expect(screen.getByTestId('kpi-closed-value')).toHaveTextContent('1')
    expect(screen.getByTestId('kpi-sales-value')).toHaveTextContent('RM 1,000')
  })
})

describe('dashboard surface', () => {
  it('renders the shipped dashboard sections with range-derived trend, leaderboard and activity data', async () => {
    await seedUser('manager@example.com', 'Manager One', 'admin')
    await seedUser('agent-a@example.com', 'Agent A', 'agent')
    await seedLead({
      name: 'Deal One',
      agent: 'Agent A',
      status: 'Closed',
      value: 8000,
      negeri: 'Selangor',
      createdAt: instantOn(0),
      closedAt: instantOn(0),
      activityLog: [{ t: new Date().toISOString(), by: 'Agent A', act: 'Status → Closed' }],
    })

    const today = getMalaysiaToday()
    await signIn('manager@example.com', 'Manager One', 'uid-manager-8')
    renderApp(connection, customRangeUrl(today, today))

    await waitFor(() => expect(screen.getByTestId('trend-card')).toBeInTheDocument())
    expect(screen.getByTestId('trend-chart')).toBeInTheDocument()
    expect(screen.getByText(/Harian/)).toBeInTheDocument()
    expect(screen.getByTestId('status-donut')).toBeInTheDocument()

    await waitFor(() => expect(screen.getByTestId('lb-row-Agent A')).toBeInTheDocument())
    const topRow = screen.getByTestId('lb-row-Agent A')
    expect(within(topRow).getByText('RM 8,000')).toBeInTheDocument()
    expect(within(topRow).getByText('1 close')).toBeInTheDocument()

    await waitFor(() => expect(screen.getByTestId('activity-0')).toBeInTheDocument())
    expect(screen.getByText(/Agent A — Status → Closed \(DEAL ONE\)/)).toBeInTheDocument()
  })

  it('shows no trace of the unshipped v12 redesign anywhere in the new dashboard', async () => {
    await seedUser('manager@example.com', 'Manager One', 'admin')
    await signIn('manager@example.com', 'Manager One', 'uid-manager-9')
    renderApp(connection, '/')

    await waitFor(() => expect(screen.getByTestId('dashboard-screen')).toBeInTheDocument())

    expect(screen.getByText('Track Performance')).toBeInTheDocument()
    expect(screen.getByText('Prestasi Sebenar vs Sasaran Bulanan')).toBeInTheDocument()
    expect(screen.getByText('Papan Pendahulu')).toBeInTheDocument()
    expect(screen.getByText('Jualan Ikut Zon')).toBeInTheDocument()
    expect(screen.getByText('Aktiviti Terkini')).toBeInTheDocument()

    // The dead redesign's distinctive class names (public/index.html:3956-3968, 3970-3990) never appear in the ported DOM.
    for (const className of ['dash-actual-grid', 'target-stack', 'target-item', 'podium-card']) {
      expect(document.querySelector(`.${className}`)).toBeNull()
    }
  })
})