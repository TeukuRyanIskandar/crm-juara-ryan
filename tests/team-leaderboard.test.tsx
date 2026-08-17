import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { LEADS_COLLECTION } from '../app/lib/db/leads'
import { USERS_COLLECTION } from '../app/lib/db/users'
import { PACKAGES_COLLECTION } from '../app/lib/db/packages'
import { CONFIG_COLLECTION } from '../app/lib/db/config'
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

const MON = ['Jan', 'Feb', 'Mac', 'Apr', 'Mei', 'Jun', 'Jul', 'Ogos', 'Sep', 'Okt', 'Nov', 'Dis']

let connection: FirebaseConnection

beforeEach(async () => {
  await resetEmulators()
  connection = createTestFirebaseConnection()
})

afterEach(async () => {
  await disposeTestFirebaseConnection(connection)
})

async function seedUser(
  email: string,
  name: string,
  role: 'agent' | 'admin',
  extra: Record<string, unknown> = {},
) {
  await adminDb.collection(USERS_COLLECTION).doc(email).set({ email, name, role, status: 'active', ...extra })
}

async function seedLead(fields: Record<string, unknown>): Promise<void> {
  await adminDb.collection(LEADS_COLLECTION).add(fields)
}

async function seedPackage(fields: Record<string, unknown>) {
  await adminDb.collection(PACKAGES_COLLECTION).add(fields)
}

async function seedStateAssignments(assignments: Record<string, unknown>) {
  await adminDb.collection(CONFIG_COLLECTION).doc('state_assignments').set(assignments)
}

async function signIn(email: string, name: string, uid: string) {
  await signInEmulatedUser(connection, { uid, email, displayName: name })
}

/** The exact instant (UTC `Date`) a Malaysia calendar day begins. */
function instantOn(offsetDays: number): Date {
  return malaysiaDayBounds(addDaysToMalaysiaDateString(getMalaysiaToday(), offsetDays)).start
}

describe('team leaderboard ranking and figures', () => {
  it('ranks agents by monthly sales with matching figures, excluding soft-deleted and out-of-month leads', async () => {
    await seedUser('manager@example.com', 'Manager One', 'admin', { cawangan: 'JT HQ Kuala Lumpur' })
    await seedUser('agent-a@example.com', 'Agent A', 'agent', { cawangan: 'JT HQ Kuala Lumpur' })
    await seedUser('agent-b@example.com', 'Agent B', 'agent', { cawangan: 'JT Nibong Tebal' })
    await seedUser('agent-c@example.com', 'Agent C', 'agent', { cawangan: 'JT Kuching' })

    await seedLead({ name: 'A Open', agent: 'Agent A', status: 'New', createdAt: instantOn(0) })
    await seedLead({
      name: 'A Closed',
      agent: 'Agent A',
      status: 'Closed',
      value: 8000,
      pax: 3,
      createdAt: instantOn(0),
      closedAt: instantOn(0),
    })
    await seedLead({
      name: 'B Closed',
      agent: 'Agent B',
      status: 'Closed',
      value: 5000,
      pax: 2,
      createdAt: instantOn(0),
      closedAt: instantOn(0),
    })
    await seedLead({ name: 'C Open 1', agent: 'Agent C', status: 'New', createdAt: instantOn(0) })
    await seedLead({ name: 'C Open 2', agent: 'Agent C', status: 'Quoted', createdAt: instantOn(0) })
    // Soft-deleted and previous-month leads must never reach any figure.
    await seedLead({
      name: 'Trashed Deal',
      agent: 'Agent A',
      status: 'Closed',
      value: 99999,
      deleted: true,
      createdAt: instantOn(0),
      closedAt: instantOn(0),
    })
    const prevMonthStart = previousDashboardRange(resolveDashboardRange({ preset: 'month' }, new Date())).start
    await seedLead({
      name: 'Last Month Deal',
      agent: 'Agent B',
      status: 'Closed',
      value: 9000,
      createdAt: malaysiaDayBounds(prevMonthStart).start,
      closedAt: malaysiaDayBounds(prevMonthStart).start,
    })

    await signIn('manager@example.com', 'Manager One', 'uid-manager-1')
    renderApp(connection, '/team')

    await waitFor(() => expect(screen.getByTestId('team-screen')).toBeInTheDocument())

    // The roster includes every active user, manager included — matching
    // legacy `rebuildAgentList` (`public/index.html:1525-1535`), which makes
    // no role distinction — so the default sales target (500000) is split
    // across all 4 active users, and the zero-stat manager ranks last.
    await waitFor(() => expect(screen.getByTestId('team-total-sales')).toHaveTextContent('RM 13,000'))
    expect(screen.getByText('Sasaran seorang: RM 125,000')).toBeInTheDocument()
    expect(screen.getByTestId('team-count')).toHaveTextContent('4 agent dipaparkan')

    const today = getMalaysiaToday()
    const [year, month1based] = today.split('-').map(Number)
    expect(screen.getByText(`Prestasi Pasukan — ${MON[month1based - 1]} ${year}`)).toBeInTheDocument()

    expect(screen.getByTestId('team-total-leads')).toHaveTextContent('5')
    expect(screen.getByTestId('team-total-closed')).toHaveTextContent('2')
    expect(screen.getByTestId('team-avg-close')).toHaveTextContent('38%')

    // Podium renders in visual order: 2nd place, then 1st, then 3rd.
    const podiums = screen.getAllByTestId(/^podium-card-/)
    expect(podiums[0]).toHaveAttribute('data-testid', 'podium-card-Agent B')
    expect(podiums[1]).toHaveAttribute('data-testid', 'podium-card-Agent A')
    expect(podiums[2]).toHaveAttribute('data-testid', 'podium-card-Agent C')
    expect(podiums[1]).toHaveClass('first')
    expect(within(podiums[1]).getByText('1', { selector: '.rank' })).toBeInTheDocument()
    expect(within(podiums[1]).getByText('👑')).toBeInTheDocument()
    expect(within(podiums[1]).getByText('RM 8,000')).toBeInTheDocument()
    expect(within(podiums[0]).getByText('RM 5,000')).toBeInTheDocument()

    const cardA = screen.getByTestId('agent-card-Agent A')
    expect(within(cardA).getByText('#1')).toBeInTheDocument()
    expect(within(cardA).getByTestId('card-Agent A-leads')).toHaveTextContent('2')
    expect(within(cardA).getByTestId('card-Agent A-closed')).toHaveTextContent('1')
    expect(within(cardA).getByTestId('card-Agent A-pax')).toHaveTextContent('3')
    expect(within(cardA).getByTestId('card-Agent A-rate')).toHaveTextContent('50%')
    expect(within(cardA).getByTestId('card-Agent A-sales')).toHaveTextContent('RM 8,000')

    const cardB = screen.getByTestId('agent-card-Agent B')
    expect(within(cardB).getByTestId('card-Agent B-leads')).toHaveTextContent('1')
    expect(within(cardB).getByTestId('card-Agent B-closed')).toHaveTextContent('1')
    expect(within(cardB).getByTestId('card-Agent B-rate')).toHaveTextContent('100%')

    const cardC = screen.getByTestId('agent-card-Agent C')
    expect(within(cardC).getByTestId('card-Agent C-leads')).toHaveTextContent('2')
    expect(within(cardC).getByTestId('card-Agent C-closed')).toHaveTextContent('0')
    expect(within(cardC).getByTestId('card-Agent C-sales')).toHaveTextContent('RM 0')

    // The zero-stat manager also gets a card, ranked last.
    const managerCard = screen.getByTestId('agent-card-Manager One')
    expect(within(managerCard).getByText('#4')).toBeInTheDocument()
    expect(within(managerCard).getByTestId('card-Manager One-leads')).toHaveTextContent('0')

    // The trashed and previous-month leads are counted nowhere.
    expect(screen.queryByText('RM 108,999')).not.toBeInTheDocument()
    expect(screen.queryByText('RM 9,000')).not.toBeInTheDocument()
  })
})

describe('team leaderboard zone filter', () => {
  it('narrows the leaderboard to one zone, survives refresh, and toggles back off', async () => {
    await seedUser('manager@example.com', 'Manager One', 'admin', { cawangan: 'JT HQ Kuala Lumpur' })
    await seedUser('agent-a@example.com', 'Agent A', 'agent', { cawangan: 'JT HQ Kuala Lumpur' })
    await seedUser('agent-b@example.com', 'Agent B', 'agent', { cawangan: 'JT Nibong Tebal' })
    await seedLead({ name: 'A Lead', agent: 'Agent A', status: 'New', createdAt: instantOn(0) })
    await seedLead({ name: 'B Lead', agent: 'Agent B', status: 'New', createdAt: instantOn(0) })

    await signIn('manager@example.com', 'Manager One', 'uid-manager-2')
    const first = renderApp(connection, '/team')

    await waitFor(() => expect(screen.getByTestId('agent-card-Agent A')).toBeInTheDocument())
    expect(screen.getByTestId('agent-card-Agent B')).toBeInTheDocument()
    expect(screen.getByTestId('team-count')).toHaveTextContent('3 agent dipaparkan')

    fireEvent.click(screen.getByTestId('zon-chip-Zon Utara'))

    await waitFor(() => expect(first.router.state.location.search).toMatchObject({ zon: 'Zon Utara' }))
    await waitFor(() => expect(screen.queryByTestId('agent-card-Agent A')).not.toBeInTheDocument())
    expect(screen.getByTestId('agent-card-Agent B')).toBeInTheDocument()
    expect(screen.getByTestId('team-count')).toHaveTextContent('1 agent dipaparkan')

    const shareableHref = first.router.state.location.href

    // A second, independent render at the captured URL preserves the zone filter.
    const second = renderApp(connection, shareableHref)
    await waitFor(() => expect(screen.getAllByTestId('agent-card-Agent B').length).toBeGreaterThan(0))
    expect(second.router.state.location.search).toMatchObject({ zon: 'Zon Utara' })
    expect(screen.queryByTestId('agent-card-Agent A')).not.toBeInTheDocument()

    // Clicking the active zone chip again clears the filter.
    fireEvent.click(screen.getByTestId('zon-chip-Zon Utara'))
    await waitFor(() => expect(second.router.state.location.search).toMatchObject({}))
    await waitFor(() => expect(screen.getByTestId('agent-card-Agent A')).toBeInTheDocument())
  })
})

describe('team leaderboard role scoping', () => {
  it('an agent viewing the screen sees every card but only their own leads counted', async () => {
    await seedUser('agent-a@example.com', 'Agent A', 'agent', { cawangan: 'JT HQ Kuala Lumpur' })
    await seedUser('agent-b@example.com', 'Agent B', 'agent', { cawangan: 'JT Nibong Tebal' })
    await seedLead({ name: 'A Open', agent: 'Agent A', status: 'New', createdAt: instantOn(0) })
    await seedLead({
      name: 'A Closed',
      agent: 'Agent A',
      status: 'Closed',
      value: 3000,
      createdAt: instantOn(0),
      closedAt: instantOn(0),
    })
    await seedLead({
      name: 'B Closed',
      agent: 'Agent B',
      status: 'Closed',
      value: 20000,
      createdAt: instantOn(0),
      closedAt: instantOn(0),
    })

    await signIn('agent-a@example.com', 'Agent A', 'uid-agent-a')
    renderApp(connection, '/team')

    // Both active agents' cards render — matching legacy, which shows the whole
    // roster — but an agent role only ever sees their own leads counted.
    await waitFor(() =>
      expect(screen.getByTestId('card-Agent A-leads')).toHaveTextContent('2'),
    )
    await waitFor(() => expect(screen.getByTestId('agent-card-Agent B')).toBeInTheDocument())
    await waitFor(() => expect(screen.getByTestId('team-count')).toHaveTextContent('2 agent dipaparkan'))

    const cardA = screen.getByTestId('agent-card-Agent A')
    expect(within(cardA).getByTestId('card-Agent A-sales')).toHaveTextContent('RM 3,000')

    const cardB = screen.getByTestId('agent-card-Agent B')
    expect(within(cardB).getByTestId('card-Agent B-leads')).toHaveTextContent('0')
    expect(within(cardB).getByTestId('card-Agent B-sales')).toHaveTextContent('RM 0')
    expect(screen.getByTestId('team-total-sales')).toHaveTextContent('RM 3,000')
  })
})

describe('team leaderboard auto-assign attribution', () => {
  it('attributes a lead created via the auto-assign form to the assigned agent', async () => {
    await seedUser('manager@example.com', 'Manager One', 'admin', { cawangan: 'JT HQ Kuala Lumpur' })
    await seedUser('agent-a@example.com', 'Agent A', 'agent', { cawangan: 'JT HQ Kuala Lumpur' })
    await seedUser('agent-b@example.com', 'Agent B', 'agent', { cawangan: 'JT Nibong Tebal' })
    await seedPackage({ name: 'Bali Explorer', price: 3000 })
    // No pre-existing Selangor lead is seeded here, so the round-robin is
    // deterministic on a fresh emulator regardless of how quickly the form's
    // leads/assignments subscriptions deliver: the sorted pool is Agent A then
    // Agent B and a zero count picks Agent A. (Round-robin *rotation* — the
    // "one existing lead already went to Agent A, so the next pick is Agent B"
    // case — is covered by ticket 09's route test, `lead-create-form.test.tsx`.)
    await seedStateAssignments({ 'Agent A': ['Selangor'], 'Agent B': ['Selangor'] })

    await signIn('manager@example.com', 'Manager One', 'uid-manager-3')
    const first = renderApp(connection, '/leads/new')

    await waitFor(() => expect(screen.getByTestId('lead-create-screen')).toBeInTheDocument())
    fireEvent.change(screen.getByLabelText('Nama penuh'), { target: { value: 'Bakri Osman' } })
    fireEvent.change(screen.getByLabelText('Telefon'), { target: { value: '0123456789' } })
    fireEvent.change(screen.getByLabelText('Negeri'), { target: { value: 'Selangor' } })
    await waitFor(() => expect(screen.getByRole('option', { name: 'Agent B' })).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: 'Simpan Lead' }))

    await waitFor(async () => {
      const snap = await adminDb.collection(LEADS_COLLECTION).get()
      const saved = snap.docs.map((d) => d.data()).find((l) => l.name === 'Bakri Osman')
      expect(saved).toMatchObject({ agent: 'Agent A', negeri: 'Selangor' })
    })
    first.unmount()

    renderApp(connection, '/team')
    await waitFor(() => expect(screen.getByTestId('agent-card-Agent B')).toBeInTheDocument())
    expect(within(screen.getByTestId('agent-card-Agent A')).getByTestId('card-Agent A-leads')).toHaveTextContent('1')
    expect(within(screen.getByTestId('agent-card-Agent B')).getByTestId('card-Agent B-leads')).toHaveTextContent('0')
  })
})