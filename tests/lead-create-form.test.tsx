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

async function seedUser(email: string, name: string, role: 'agent' | 'admin') {
  await adminDb.collection(USERS_COLLECTION).doc(email).set({ email, name, role, status: 'active' })
}

async function seedPackage(fields: Record<string, unknown>) {
  await adminDb.collection(PACKAGES_COLLECTION).add(fields)
}

async function seedLead(fields: Record<string, unknown>) {
  await adminDb.collection(LEADS_COLLECTION).add(fields)
}

async function seedStateAssignments(assignments: Record<string, unknown>) {
  await adminDb.collection(CONFIG_COLLECTION).doc('state_assignments').set(assignments)
}

async function signIn(email: string, name: string, uid: string) {
  await signInEmulatedUser(connection, { uid, email, displayName: name })
}

async function fillRequiredFields(name: string, phone: string) {
  fireEvent.change(screen.getByLabelText('Nama penuh'), { target: { value: name } })
  fireEvent.change(screen.getByLabelText('Telefon'), { target: { value: phone } })
}

async function getSavedLeads(): Promise<Array<Record<string, unknown>>> {
  const snap = await adminDb.collection(LEADS_COLLECTION).get()
  return snap.docs.map((d) => d.data())
}

describe('lead create form', () => {
  it('recalculates the displayed price live as room mix and the school-holiday toggle change', async () => {
    await seedUser('manager@example.com', 'Manager One', 'admin')
    await seedPackage({ name: 'Bali Explorer', price: 3000, bilik: { b2: 4000 } })

    await signIn('manager@example.com', 'Manager One', 'uid-manager-1')
    renderApp(connection, '/leads/new')

    await waitFor(() => expect(screen.getByTestId('lead-create-screen')).toBeInTheDocument())
    await waitFor(() => expect(screen.getByLabelText('Pakej')).toHaveValue('Bali Explorer'))

    // Default room mix: 1 pax in the ber-4 room, base package price, no surcharge.
    await waitFor(() => expect(screen.getByLabelText('Nilai (RM)')).toHaveValue(3000))

    fireEvent.click(screen.getByLabelText(/Cuti sekolah/))
    await waitFor(() => expect(screen.getByLabelText('Nilai (RM)')).toHaveValue(3750))

    // Move the pax into the ber-2 room, which has a package-specific override rate.
    fireEvent.change(screen.getByLabelText('Bilik ber-4 pax'), { target: { value: '0' } })
    fireEvent.change(screen.getByLabelText('Bilik ber-2 pax'), { target: { value: '1' } })
    await waitFor(() => expect(screen.getByLabelText('Nilai (RM)')).toHaveValue(4750))
  })

  it('rejects saving when the room mix does not add up to the total pax', async () => {
    await seedUser('manager@example.com', 'Manager One', 'admin')
    await seedPackage({ name: 'Bali Explorer', price: 3000 })

    await signIn('manager@example.com', 'Manager One', 'uid-manager-2')
    renderApp(connection, '/leads/new')

    await waitFor(() => expect(screen.getByTestId('lead-create-screen')).toBeInTheDocument())
    await fillRequiredFields('Rohani Ismail', '0123456789')

    fireEvent.change(screen.getByLabelText('Jumlah pax'), { target: { value: '5' } })
    // Break the auto-synced allocation so it no longer matches the total pax.
    fireEvent.change(screen.getByLabelText('Bilik ber-4 pax'), { target: { value: '2' } })

    fireEvent.click(screen.getByRole('button', { name: 'Simpan Lead' }))

    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('Agihan bilik mesti sama dengan jumlah pax. Sekarang 2 daripada 5 pax.'),
    )
    expect(await getSavedLeads()).toHaveLength(0)
  })

  it('rejects saving an incomplete customer name and does not write a lead', async () => {
    await seedUser('manager@example.com', 'Manager One', 'admin')
    await seedPackage({ name: 'Bali Explorer', price: 3000 })

    await signIn('manager@example.com', 'Manager One', 'uid-manager-3')
    renderApp(connection, '/leads/new')

    await waitFor(() => expect(screen.getByTestId('lead-create-screen')).toBeInTheDocument())
    await fillRequiredFields('Al', '0123456789')

    fireEvent.click(screen.getByRole('button', { name: 'Simpan Lead' }))

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Sila isi nama penuh pelanggan'))
    expect(await getSavedLeads()).toHaveLength(0)
  })

  it('auto-assign picks the correct next agent in the state round-robin on save', async () => {
    await seedUser('manager@example.com', 'Manager One', 'admin')
    await seedUser('agent-a@example.com', 'Agent A', 'agent')
    await seedUser('agent-b@example.com', 'Agent B', 'agent')
    await seedPackage({ name: 'Bali Explorer', price: 3000 })
    await seedStateAssignments({ 'Agent A': ['Selangor'], 'Agent B': ['Selangor'] })
    // One existing Selangor lead already went to Agent A (index 0 of the sorted pool),
    // so the next round-robin pick should be Agent B (index 1).
    await seedLead({ name: 'Existing', negeri: 'Selangor', agent: 'Agent A', status: 'New' })

    await signIn('manager@example.com', 'Manager One', 'uid-manager-4')
    renderApp(connection, '/leads/new')

    await waitFor(() => expect(screen.getByTestId('lead-create-screen')).toBeInTheDocument())
    await fillRequiredFields('Bakri Osman', '0123456789')
    fireEvent.change(screen.getByLabelText('Negeri'), { target: { value: 'Selangor' } })
    expect(screen.getByLabelText('Agent')).toHaveValue('__AUTO__')

    // Wait for the active-agent list (loaded from a separate subscription) to
    // populate before submitting, so auto-assign has a pool to pick from.
    await waitFor(() => expect(screen.getByRole('option', { name: 'Agent B' })).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: 'Simpan Lead' }))

    await waitFor(async () => {
      const leads = await getSavedLeads()
      expect(leads.find((l) => l.name === 'Bakri Osman')).toMatchObject({ agent: 'Agent B', negeri: 'Selangor' })
    })
  })

  it('a trashed lead does not skew the round-robin count', async () => {
    await seedUser('manager@example.com', 'Manager One', 'admin')
    await seedUser('agent-a@example.com', 'Agent A', 'agent')
    await seedUser('agent-b@example.com', 'Agent B', 'agent')
    await seedPackage({ name: 'Bali Explorer', price: 3000 })
    await seedStateAssignments({ 'Agent A': ['Kedah'], 'Agent B': ['Kedah'] })
    // A soft-deleted Kedah lead already went to Agent A — since trashed leads
    // are excluded from the round-robin count, the next pick should still be
    // Agent A (index 0 of the sorted pool), not Agent B.
    await seedLead({ name: 'Trashed', negeri: 'Kedah', agent: 'Agent A', status: 'Lost', deleted: true })

    await signIn('manager@example.com', 'Manager One', 'uid-manager-5')
    renderApp(connection, '/leads/new')

    await waitFor(() => expect(screen.getByTestId('lead-create-screen')).toBeInTheDocument())
    await fillRequiredFields('Dara Aziz', '0123456789')
    fireEvent.change(screen.getByLabelText('Negeri'), { target: { value: 'Kedah' } })

    await waitFor(() => expect(screen.getByRole('option', { name: 'Agent B' })).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: 'Simpan Lead' }))

    await waitFor(async () => {
      const leads = await getSavedLeads()
      expect(leads.find((l) => l.name === 'Dara Aziz')).toMatchObject({ agent: 'Agent A', negeri: 'Kedah' })
    })
  })

  it('a newly created lead appears in the leads list for the agent it was assigned to', async () => {
    await seedUser('agent-a@example.com', 'Agent A', 'agent')
    await seedPackage({ name: 'Bali Explorer', price: 3000 })

    await signIn('agent-a@example.com', 'Agent A', 'uid-agent-a')
    renderApp(connection, '/leads/new')

    await waitFor(() => expect(screen.getByTestId('lead-create-screen')).toBeInTheDocument())
    // An agent's own lead form has no agent picker: the field is fixed to their own name.
    expect(screen.getByLabelText('Agent')).toHaveValue('Agent A')
    // A phone typed with legacy-style punctuation must be stored verbatim,
    // not reformatted to normalizePhoneMY's digits-only `60...` form (that
    // normalization is only used to validate length, matching legacy `saveLead`).
    await fillRequiredFields('Chong Wei', '012-345 6789')

    fireEvent.click(screen.getByRole('button', { name: 'Simpan Lead' }))

    renderApp(connection, '/leads')
    await waitFor(() => expect(screen.getByText('Chong Wei')).toBeInTheDocument())
    expect(await getSavedLeads()).toMatchObject([{ name: 'Chong Wei', agent: 'Agent A', phone: '012-345 6789' }])
  })
})
