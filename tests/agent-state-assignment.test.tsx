import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { LEADS_COLLECTION } from '../app/lib/db/leads'
import { USERS_COLLECTION } from '../app/lib/db/users'
import { PACKAGES_COLLECTION } from '../app/lib/db/packages'
import { CONFIG_COLLECTION } from '../app/lib/db/config'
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

async function seedUser(
  email: string,
  name: string,
  role: 'agent' | 'admin' | 'superadmin',
  status: 'active' | 'pending' | 'inactive' = 'active',
) {
  await adminDb.collection(USERS_COLLECTION).doc(email).set({ email, name, role, status })
}

async function seedStateAssignments(assignments: Record<string, unknown>) {
  await adminDb.collection(CONFIG_COLLECTION).doc('state_assignments').set(assignments)
}

async function getStateAssignments(): Promise<Record<string, unknown> | undefined> {
  const snap = await adminDb.collection(CONFIG_COLLECTION).doc('state_assignments').get()
  return snap.data()
}

async function signIn(email: string, name: string, uid: string) {
  await signInEmulatedUser(connection, { uid, email, displayName: name })
}

describe('agent screen — agent-to-state assignment management', () => {
  it('assigning a state to an agent persists coverage through the db seam', async () => {
    await seedUser('super@example.com', 'Super Admin', 'superadmin')
    await seedUser('izzati@example.com', 'Izzati', 'agent')

    await signIn('super@example.com', 'Super Admin', 'uid-super-ng1')
    renderApp(connection, '/agent')
    await waitFor(() => expect(screen.getByTestId('agent-screen')).toBeInTheDocument())
    await waitFor(() => expect(screen.getByTestId('ag-ng-card-Izzati')).toBeInTheDocument())

    fireEvent.click(screen.getByTestId('ag-ng-head-Izzati'))
    await waitFor(() => expect(screen.getByTestId('ag-ng-chip-Izzati-Selangor')).toBeInTheDocument())

    fireEvent.click(screen.getByTestId('ag-ng-chip-Izzati-Selangor'))

    await waitFor(async () => {
      const data = await getStateAssignments()
      expect(data).toEqual({ Izzati: ['Selangor'] })
    })
  })

  it('toggling a state off removes it from the coverage list', async () => {
    await seedUser('super@example.com', 'Super Admin', 'superadmin')
    await seedUser('izzati@example.com', 'Izzati', 'agent')
    await seedStateAssignments({ Izzati: ['Selangor', 'Johor'] })

    await signIn('super@example.com', 'Super Admin', 'uid-super-ng2')
    renderApp(connection, '/agent')
    await waitFor(() => expect(screen.getByTestId('ag-ng-card-Izzati')).toBeInTheDocument())
    // Wait for the subscription to deliver the seeded assignments before
    // interacting — the summary pill reflects the loaded coverage.
    await waitFor(() => expect(screen.getByText('2 negeri')).toBeInTheDocument())

    fireEvent.click(screen.getByTestId('ag-ng-head-Izzati'))
    await waitFor(() => expect(screen.getByTestId('ag-ng-chip-Izzati-Selangor')).toBeInTheDocument())

    fireEvent.click(screen.getByTestId('ag-ng-chip-Izzati-Selangor'))

    await waitFor(async () => {
      const data = await getStateAssignments()
      expect(data).toEqual({ Izzati: ['Johor'] })
    })
  })

  it('the "Semua Negeri (HQ)" toggle sets ALL coverage, and toggling again clears it', async () => {
    await seedUser('super@example.com', 'Super Admin', 'superadmin')
    await seedUser('aina@example.com', 'Aina', 'agent')

    await signIn('super@example.com', 'Super Admin', 'uid-super-ng3')
    renderApp(connection, '/agent')
    await waitFor(() => expect(screen.getByTestId('ag-ng-card-Aina')).toBeInTheDocument())

    fireEvent.click(screen.getByTestId('ag-ng-head-Aina'))
    await waitFor(() => expect(screen.getByTestId('ag-ng-all-Aina')).toBeInTheDocument())

    fireEvent.click(screen.getByTestId('ag-ng-all-Aina'))
    await waitFor(async () => {
      const data = await getStateAssignments()
      expect(data).toEqual({ Aina: ['ALL'] })
    })
    // Wait for the subscription to round-trip the write before clicking again.
    await waitFor(() => expect(screen.getByText('Semua Negeri')).toBeInTheDocument())

    fireEvent.click(screen.getByTestId('ag-ng-all-Aina'))
    await waitFor(async () => {
      const data = await getStateAssignments()
      expect(data).toEqual({ Aina: [] })
    })
  })

  it('toggling a specific state while ALL is set clears ALL first (no ALL+state mix)', async () => {
    await seedUser('super@example.com', 'Super Admin', 'superadmin')
    await seedUser('aina@example.com', 'Aina', 'agent')
    await seedStateAssignments({ Aina: ['ALL'] })

    await signIn('super@example.com', 'Super Admin', 'uid-super-ng4')
    renderApp(connection, '/agent')
    await waitFor(() => expect(screen.getByTestId('ag-ng-card-Aina')).toBeInTheDocument())
    // Wait for the subscription to deliver the seeded ALL coverage.
    await waitFor(() => expect(screen.getByText('Semua Negeri')).toBeInTheDocument())

    fireEvent.click(screen.getByTestId('ag-ng-head-Aina'))
    await waitFor(() => expect(screen.getByTestId('ag-ng-chip-Aina-Selangor')).toBeInTheDocument())

    fireEvent.click(screen.getByTestId('ag-ng-chip-Aina-Selangor'))

    await waitFor(async () => {
      const data = await getStateAssignments()
      expect(data).toEqual({ Aina: ['Selangor'] })
    })
  })

  it('removing an agent state coverage causes new leads for that state to fall back to the ALL pool', async () => {
    // Agent A covers Selangor only; Agent B covers ALL. No one covers Kedah
    // by name, so a Kedah lead must fall back to the ALL pool (Agent B).
    await seedUser('super@example.com', 'Super Admin', 'superadmin')
    await seedUser('agent-a@example.com', 'Agent A', 'agent')
    await seedUser('agent-b@example.com', 'Agent B', 'agent')
    await seedStateAssignments({ 'Agent A': ['Selangor'], 'Agent B': ['ALL'] })
    await adminDb.collection(PACKAGES_COLLECTION).add({ name: 'Bali Explorer', price: 3000 })

    await signIn('super@example.com', 'Super Admin', 'uid-super-ng5')
    renderApp(connection, '/leads/new')
    await waitFor(() => expect(screen.getByTestId('lead-create-screen')).toBeInTheDocument())

    fireEvent.change(screen.getByLabelText('Nama penuh'), { target: { value: 'Kedah Customer' } })
    fireEvent.change(screen.getByLabelText('Telefon'), { target: { value: '0123456789' } })
    fireEvent.change(screen.getByLabelText('Negeri'), { target: { value: 'Kedah' } })
    await waitFor(() => expect(screen.getByRole('option', { name: 'Agent B' })).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: 'Simpan Lead' }))

    await waitFor(async () => {
      const snap = await adminDb.collection(LEADS_COLLECTION).where('name', '==', 'Kedah Customer').get()
      expect(snap.docs.length).toBe(1)
      expect(snap.docs[0].data()).toMatchObject({ agent: 'Agent B', negeri: 'Kedah' })
    })
  })

  it('a non-superadmin (admin) cannot see the Agihan Negeri section', async () => {
    await seedUser('admin@example.com', 'Admin One', 'admin')
    await seedUser('agent-a@example.com', 'Agent A', 'agent')

    await signIn('admin@example.com', 'Admin One', 'uid-admin-ng')
    renderApp(connection, '/agent')
    await waitFor(() => expect(screen.getByTestId('agent-screen')).toBeInTheDocument())
    await waitFor(() => expect(screen.getByText('Agent A')).toBeInTheDocument())

    expect(screen.queryByText('Agihan Negeri')).not.toBeInTheDocument()
    expect(screen.queryByTestId('ag-ng-list')).not.toBeInTheDocument()
  })
})
