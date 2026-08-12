import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { LEADS_COLLECTION } from '../app/lib/db/leads'
import { USERS_COLLECTION } from '../app/lib/db/users'
import { PACKAGES_COLLECTION } from '../app/lib/db/packages'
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

async function seedPackage(fields: Record<string, unknown>) {
  await adminDb.collection(PACKAGES_COLLECTION).add(fields)
}

async function seedLead(fields: Record<string, unknown>): Promise<string> {
  const ref = await adminDb.collection(LEADS_COLLECTION).add(fields)
  return ref.id
}

async function getLead(id: string): Promise<Record<string, unknown> | undefined> {
  const snap = await adminDb.collection(LEADS_COLLECTION).doc(id).get()
  return snap.data()
}

async function signIn(email: string, name: string, uid: string) {
  await signInEmulatedUser(connection, { uid, email, displayName: name })
}

/** Drags a rendered pipeline card onto a rendered pipeline column, via the same dragstart/dragover/drop sequence the real board wires up. No native `DataTransfer` is involved: the board carries the dragged id in component state, matching the legacy app's own `dragId` module variable. */
function dragCardToColumn(leadId: string, statusSlug: string) {
  const card = screen.getByTestId(`pipeline-card-${leadId}`)
  const column = screen.getByTestId(`pipeline-column-${statusSlug}`)
  fireEvent.dragStart(card)
  fireEvent.dragOver(column)
  fireEvent.drop(column)
}

describe('pipeline drag-and-drop', () => {
  it('drags a lead card into each of the seven status columns, persisting the status and appending an activity-log entry', async () => {
    await seedUser('manager@example.com', 'Manager One', 'admin')
    const id = await seedLead({
      name: 'Rohani Ismail',
      phone: '0123456789',
      negeri: 'Selangor',
      pakej: 'Bali Explorer',
      pax: 2,
      agent: 'Manager One',
      status: 'New',
      value: 5000,
      activityLog: [{ t: '2026-01-01T00:00:00.000Z', by: 'Sistem', act: 'Lead dicipta' }],
    })

    await signIn('manager@example.com', 'Manager One', 'uid-manager-1')
    renderApp(connection, '/pipeline')

    await waitFor(() => expect(screen.getByTestId('pipeline-screen')).toBeInTheDocument())
    await waitFor(() => expect(screen.getByTestId(`pipeline-card-${id}`)).toBeInTheDocument())

    const transitions: Array<[string, string]> = [
      ['New', 'Contacted'],
      ['Contacted', 'Quoted'],
      ['Quoted', 'Follow-Up'],
      ['Follow Up', 'Appointed'],
      ['Appointed', 'Closed'],
      ['Closed', 'Lost'],
      ['Lost', 'New'],
    ]

    let expectedLogLength = 1
    for (const [, targetSlug] of transitions) {
      dragCardToColumn(id, targetSlug)
      const expectedStatus = targetSlug.replace('-', ' ')
      expectedLogLength += 1

      await waitFor(async () => {
        const lead = await getLead(id)
        expect(lead).toMatchObject({ status: expectedStatus })
        const log = lead?.activityLog as Array<{ by: string; act: string }>
        expect(log).toHaveLength(expectedLogLength)
        expect(log[log.length - 1]).toMatchObject({ by: 'Manager One', act: `Status → ${expectedStatus}` })
      })

      // Re-locate the card: it re-renders inside the new column after each drop.
      await waitFor(() => expect(screen.getByTestId(`pipeline-card-${id}`)).toBeInTheDocument())
    }
  })

  it('stamps closedAt and auto-fills a missing value from package price × pax when dropped onto Closed', async () => {
    await seedUser('manager@example.com', 'Manager One', 'admin')
    await seedPackage({ name: 'Bali Explorer', price: 3000 })
    const id = await seedLead({
      name: 'No Value Yet',
      pakej: 'Bali Explorer',
      pax: 2,
      agent: 'Manager One',
      status: 'Quoted',
      value: 0,
      cutiSekolah: false,
      activityLog: [],
    })

    await signIn('manager@example.com', 'Manager One', 'uid-manager-2')
    renderApp(connection, '/pipeline')

    await waitFor(() => expect(screen.getByTestId(`pipeline-card-${id}`)).toBeInTheDocument())

    // The board withholds the Closed auto-fill until the packages subscription
    // has delivered its first snapshot (see pipeline.tsx's `packagesLoaded`
    // guard), so re-issuing the drag here is safe even if the first attempt
    // lands in that brief window: an unsuccessful attempt is a no-op.
    await waitFor(async () => {
      dragCardToColumn(id, 'Closed')
      const lead = await getLead(id)
      expect(lead).toMatchObject({ status: 'Closed', value: 6000 })
      expect(typeof lead?.closedAt).toBe('string')
    })
  })

  it('dropping a card back onto its own column is a no-op: no write, no duplicate log entry', async () => {
    await seedUser('manager@example.com', 'Manager One', 'admin')
    const id = await seedLead({
      name: 'Stays Put',
      agent: 'Manager One',
      status: 'Quoted',
      activityLog: [{ t: '2026-01-01T00:00:00.000Z', by: 'Sistem', act: 'Lead dicipta' }],
    })

    await signIn('manager@example.com', 'Manager One', 'uid-manager-3')
    renderApp(connection, '/pipeline')

    await waitFor(() => expect(screen.getByTestId(`pipeline-card-${id}`)).toBeInTheDocument())
    dragCardToColumn(id, 'Quoted')

    // Give any errant write a moment to land before asserting it didn't.
    await new Promise((resolve) => setTimeout(resolve, 300))
    const lead = await getLead(id)
    expect(lead).toMatchObject({ status: 'Quoted' })
    expect(lead?.activityLog).toHaveLength(1)
  })

  it('an agent sees and can only drag their own leads on the pipeline board', async () => {
    await seedUser('agent-a@example.com', 'Agent A', 'agent')
    const ownId = await seedLead({ name: 'Owned By A', agent: 'Agent A', status: 'New', activityLog: [] })
    await seedLead({ name: 'Owned By B', agent: 'Agent B', status: 'New', activityLog: [] })

    await signIn('agent-a@example.com', 'Agent A', 'uid-agent-a')
    renderApp(connection, '/pipeline')

    await waitFor(() => expect(screen.getByTestId('pipeline-screen')).toBeInTheDocument())
    await waitFor(() => expect(screen.getByTestId(`pipeline-card-${ownId}`)).toBeInTheDocument())
    expect(screen.queryByText('Owned By B')).not.toBeInTheDocument()

    dragCardToColumn(ownId, 'Contacted')

    await waitFor(async () => {
      const lead = await getLead(ownId)
      expect(lead).toMatchObject({ status: 'Contacted' })
    })
  })

  it('a manager sees every non-deleted lead on the board, with soft-deleted leads excluded', async () => {
    await seedUser('manager@example.com', 'Manager One', 'admin')
    await seedLead({ name: 'Owned By A', agent: 'Agent A', status: 'New', activityLog: [] })
    await seedLead({ name: 'Owned By B', agent: 'Agent B', status: 'New', activityLog: [] })
    await seedLead({ name: 'Trashed Lead', agent: 'Agent A', status: 'Lost', deleted: true, activityLog: [] })

    await signIn('manager@example.com', 'Manager One', 'uid-manager-4')
    renderApp(connection, '/pipeline')

    await waitFor(() => expect(screen.getByText('Owned By A')).toBeInTheDocument())
    expect(screen.getByText('Owned By B')).toBeInTheDocument()
    expect(screen.queryByText('Trashed Lead')).not.toBeInTheDocument()
  })
})
