import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { LEADS_COLLECTION } from '../app/lib/db/leads'
import { USERS_COLLECTION } from '../app/lib/db/users'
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

async function seedUser(email: string, name: string, role: 'agent' | 'admin') {
  await adminDb.collection(USERS_COLLECTION).doc(email).set({ email, name, role, status: 'active' })
}

async function seedLead(fields: Record<string, unknown>) {
  await adminDb.collection(LEADS_COLLECTION).add(fields)
}

// Signs in before the route ever renders, so the auth gate resolves straight
// from 'loading' to 'authenticated' — matching a real visitor who already has
// a Firebase session and lands directly on a deep link. (Rendering the route
// first and signing in afterwards would race the `_authenticated` layout's
// signed-out redirect to `/login`, and `login.tsx` always sends a completed
// sign-in to `/` rather than back to the originally requested URL — a
// separate, pre-existing gap in ticket 02's auth gate, not this ticket's to fix.)
async function signIn(email: string, name: string, uid: string) {
  await signInEmulatedUser(connection, { uid, email, displayName: name })
}

describe('leads list screen', () => {
  it('scopes visible leads by role: an agent sees only their own leads', async () => {
    await seedUser('agent-a@example.com', 'Agent A', 'agent')
    await seedLead({ name: 'Owned By A', agent: 'Agent A', status: 'New' })
    await seedLead({ name: 'Owned By B', agent: 'Agent B', status: 'New' })

    await signIn('agent-a@example.com', 'Agent A', 'uid-agent-a')
    renderApp(connection, '/leads')

    await waitFor(() => expect(screen.getByTestId('leads-screen')).toBeInTheDocument())
    await waitFor(() => expect(screen.getByText('Owned By A')).toBeInTheDocument())
    expect(screen.queryByText('Owned By B')).not.toBeInTheDocument()
    // The agent-scoped advanced filter is hidden for an agent role.
    expect(screen.queryByLabelText('Tapis agent')).not.toBeInTheDocument()
  })

  it('a manager sees every non-deleted lead, with soft-deleted leads excluded', async () => {
    await seedUser('manager@example.com', 'Manager One', 'admin')
    await seedLead({ name: 'Owned By A', agent: 'Agent A', status: 'New' })
    await seedLead({ name: 'Owned By B', agent: 'Agent B', status: 'New' })
    await seedLead({ name: 'Trashed Lead', agent: 'Agent A', status: 'Lost', deleted: true })

    await signIn('manager@example.com', 'Manager One', 'uid-manager-1')
    renderApp(connection, '/leads')

    await waitFor(() => expect(screen.getByText('Owned By A')).toBeInTheDocument())
    expect(screen.getByText('Owned By B')).toBeInTheDocument()
    expect(screen.queryByText('Trashed Lead')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Tapis agent')).toBeInTheDocument()
  })

  it('a status filter updates the URL, and a fresh render at that URL preserves it', async () => {
    await seedUser('manager@example.com', 'Manager One', 'admin')
    await seedLead({ name: 'New Lead', agent: 'Agent A', status: 'New' })
    await seedLead({ name: 'Contacted Lead', agent: 'Agent A', status: 'Contacted' })

    await signIn('manager@example.com', 'Manager One', 'uid-manager-2')
    const first = renderApp(connection, '/leads')

    await waitFor(() => expect(screen.getByText('New Lead')).toBeInTheDocument())
    expect(screen.getByText('Contacted Lead')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /^New\b/ }))

    await waitFor(() => expect(first.router.state.location.search).toMatchObject({ status: 'New' }))
    await waitFor(() => expect(screen.queryByText('Contacted Lead')).not.toBeInTheDocument())
    expect(screen.getByText('New Lead')).toBeInTheDocument()

    const shareableHref = first.router.state.location.href

    // A second, independent render at the captured URL — simulating a refresh
    // or another session opening a shared link — must show the same filtered result.
    const second = renderApp(connection, shareableHref)
    await waitFor(() => expect(screen.getAllByText('New Lead').length).toBeGreaterThan(0))
    expect(second.router.state.location.search).toMatchObject({ status: 'New' })
    expect(screen.queryAllByText('Contacted Lead')).toHaveLength(0)
  })

  it('paginates at 12 leads per page, and a page number in the URL is honored directly', async () => {
    await seedUser('manager@example.com', 'Manager One', 'admin')
    for (let i = 1; i <= 13; i++) {
      await seedLead({ name: `Lead ${String(i).padStart(2, '0')}`, agent: 'Agent A', status: 'New' })
    }

    await signIn('manager@example.com', 'Manager One', 'uid-manager-3')
    renderApp(connection, '/leads')

    // Firestore's snapshot order isn't insertion order, so page contents are
    // asserted by count, not by which specific lead lands on which page.
    await waitFor(() => expect(document.querySelectorAll('.leads-table tbody tr')).toHaveLength(12))

    renderApp(connection, '/leads?page=2')
    // Both renders' DOM now coexist (RTL only cleans up between tests), so the
    // second render's page-2 row (1 lead) adds to the first render's 12.
    await waitFor(() => expect(document.querySelectorAll('.leads-table tbody tr')).toHaveLength(13))
  })

  it('the advanced "senyap" checkbox filters to Contacted leads gone quiet 3+ days', async () => {
    await seedUser('manager@example.com', 'Manager One', 'admin')
    const staleDate = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString()
    const freshDate = new Date().toISOString()
    await seedLead({ name: 'Stale Contact', agent: 'Agent A', status: 'Contacted', updatedAt: staleDate })
    await seedLead({ name: 'Fresh Contact', agent: 'Agent A', status: 'Contacted', updatedAt: freshDate })

    await signIn('manager@example.com', 'Manager One', 'uid-manager-4')
    renderApp(connection, '/leads')

    await waitFor(() => expect(screen.getByText('Stale Contact')).toBeInTheDocument())
    expect(screen.getByText('Fresh Contact')).toBeInTheDocument()

    fireEvent.click(screen.getByLabelText('Hanya lead senyap 3 hari+'))

    await waitFor(() => expect(screen.queryByText('Fresh Contact')).not.toBeInTheDocument())
    expect(screen.getByText('Stale Contact')).toBeInTheDocument()
  })

  it('the search box filters across name/phone/negeri/pakej/agent/campaign', async () => {
    await seedUser('manager@example.com', 'Manager One', 'admin')
    await seedLead({ name: 'Ali Bali', agent: 'Agent A', status: 'New', pakej: 'Bali Explorer' })
    await seedLead({ name: 'Bakri', agent: 'Agent A', status: 'New', pakej: 'Tokyo Dash' })

    await signIn('manager@example.com', 'Manager One', 'uid-manager-5')
    renderApp(connection, '/leads')

    await waitFor(() => expect(screen.getByText('Ali Bali')).toBeInTheDocument())

    fireEvent.change(screen.getByLabelText('Cari lead'), { target: { value: 'bali' } })

    await waitFor(() => expect(screen.queryByText('Bakri')).not.toBeInTheDocument(), { timeout: 2000 })
    expect(screen.getByText('Ali Bali')).toBeInTheDocument()
  })
})
