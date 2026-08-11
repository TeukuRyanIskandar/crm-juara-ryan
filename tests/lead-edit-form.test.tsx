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

describe('lead edit form', () => {
  it("persists edited fields through the db seam and reflects them in the leads list", async () => {
    await seedUser('manager@example.com', 'Manager One', 'admin')
    await seedPackage({ name: 'Bali Explorer', price: 3000 })
    const id = await seedLead({
      name: 'Original Name',
      phone: '0123456789',
      negeri: 'Selangor',
      pakej: 'Bali Explorer',
      pax: 1,
      status: 'New',
      agent: 'Manager One',
      value: 3000,
      cutiSekolah: false,
      bilikDetail: [{ bilik: 'b4', pax: 1 }],
      notes: '',
      activityLog: [{ t: '2026-01-01T00:00:00.000Z', by: 'Sistem', act: 'Lead dicipta' }],
    })

    await signIn('manager@example.com', 'Manager One', 'uid-manager-1')
    renderApp(connection, `/leads/${id}/edit`)

    await waitFor(() => expect(screen.getByTestId('lead-edit-screen')).toBeInTheDocument())
    await waitFor(() => expect(screen.getByLabelText('Nama penuh')).toHaveValue('Original Name'))

    fireEvent.change(screen.getByLabelText('Nama penuh'), { target: { value: 'Updated Name' } })
    fireEvent.change(screen.getByLabelText('Nota'), { target: { value: 'Follow up next week' } })
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Lead' }))

    await waitFor(async () => {
      const lead = await getLead(id)
      expect(lead).toMatchObject({ name: 'Updated Name', notes: 'Follow up next week' })
    })

    renderApp(connection, '/leads')
    await waitFor(() => expect(screen.getByText('Updated Name')).toBeInTheDocument())
  })

  it('appends a generic "dikemaskini" activity-log entry when the status is unchanged', async () => {
    await seedUser('manager@example.com', 'Manager One', 'admin')
    await seedPackage({ name: 'Bali Explorer', price: 3000 })
    const id = await seedLead({
      name: 'Rohani Ismail',
      phone: '0123456789',
      negeri: 'Selangor',
      pakej: 'Bali Explorer',
      pax: 1,
      status: 'New',
      agent: 'Manager One',
      value: 3000,
      bilikDetail: [{ bilik: 'b4', pax: 1 }],
      activityLog: [{ t: '2026-01-01T00:00:00.000Z', by: 'Sistem', act: 'Lead dicipta' }],
    })

    await signIn('manager@example.com', 'Manager One', 'uid-manager-2')
    renderApp(connection, `/leads/${id}/edit`)

    await waitFor(() => expect(screen.getByLabelText('Nama penuh')).toHaveValue('Rohani Ismail'))
    fireEvent.change(screen.getByLabelText('Nota'), { target: { value: 'Called, no answer' } })
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Lead' }))

    await waitFor(async () => {
      const lead = await getLead(id)
      const log = lead?.activityLog as Array<{ t: string; by: string; act: string }>
      expect(log).toHaveLength(2)
      expect(log[1]).toMatchObject({ by: 'Manager One', act: 'Lead dikemaskini' })
    })
  })

  it('appends a status-transition activity-log entry and stamps closedAt only on newly closing', async () => {
    await seedUser('manager@example.com', 'Manager One', 'admin')
    await seedPackage({ name: 'Bali Explorer', price: 3000 })
    const id = await seedLead({
      name: 'Rohani Ismail',
      phone: '0123456789',
      negeri: 'Selangor',
      pakej: 'Bali Explorer',
      pax: 1,
      status: 'New',
      agent: 'Manager One',
      value: 3000,
      bilikDetail: [{ bilik: 'b4', pax: 1 }],
      activityLog: [{ t: '2026-01-01T00:00:00.000Z', by: 'Sistem', act: 'Lead dicipta' }],
    })

    await signIn('manager@example.com', 'Manager One', 'uid-manager-3')
    renderApp(connection, `/leads/${id}/edit`)

    await waitFor(() => expect(screen.getByLabelText('Nama penuh')).toHaveValue('Rohani Ismail'))
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'Closed' } })
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Lead' }))

    await waitFor(async () => {
      const lead = await getLead(id)
      expect(lead).toMatchObject({ status: 'Closed' })
      expect(typeof lead?.closedAt).toBe('string')
      const log = lead?.activityLog as Array<{ t: string; by: string; act: string }>
      expect(log).toHaveLength(2)
      expect(log[1]).toMatchObject({ by: 'Manager One', act: 'Status → Closed' })
    })
  })

  it('recalculates the displayed price live when editing, even though the loaded value was manually set', async () => {
    await seedUser('manager@example.com', 'Manager One', 'admin')
    await seedPackage({ name: 'Bali Explorer', price: 3000 })
    // A value that doesn't match the formula, simulating a manually-overridden price on save —
    // the edit form must still start displaying it (touched), but recalculate the moment a
    // pricing-relevant field changes, exactly like the create form.
    const id = await seedLead({
      name: 'Rohani Ismail',
      phone: '0123456789',
      negeri: 'Selangor',
      pakej: 'Bali Explorer',
      pax: 1,
      status: 'New',
      agent: 'Manager One',
      value: 9999,
      cutiSekolah: false,
      bilikDetail: [{ bilik: 'b4', pax: 1 }],
      activityLog: [],
    })

    await signIn('manager@example.com', 'Manager One', 'uid-manager-4')
    renderApp(connection, `/leads/${id}/edit`)

    await waitFor(() => expect(screen.getByLabelText('Nilai (RM)')).toHaveValue(9999))

    fireEvent.click(screen.getByLabelText(/Cuti sekolah/))
    await waitFor(() => expect(screen.getByLabelText('Nilai (RM)')).toHaveValue(3750))
  })

  it('rejects saving an edit when the room mix no longer adds up to the total pax', async () => {
    await seedUser('manager@example.com', 'Manager One', 'admin')
    await seedPackage({ name: 'Bali Explorer', price: 3000 })
    const id = await seedLead({
      name: 'Rohani Ismail',
      phone: '0123456789',
      negeri: 'Selangor',
      pakej: 'Bali Explorer',
      pax: 2,
      status: 'New',
      agent: 'Manager One',
      value: 6000,
      bilikDetail: [{ bilik: 'b4', pax: 2 }],
      activityLog: [],
    })

    await signIn('manager@example.com', 'Manager One', 'uid-manager-5')
    renderApp(connection, `/leads/${id}/edit`)

    await waitFor(() => expect(screen.getByLabelText('Jumlah pax')).toHaveValue(2))
    fireEvent.change(screen.getByLabelText('Bilik ber-4 pax'), { target: { value: '1' } })

    fireEvent.click(screen.getByRole('button', { name: 'Simpan Lead' }))

    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('Agihan bilik mesti sama dengan jumlah pax. Sekarang 1 daripada 2 pax.'),
    )
    const lead = await getLead(id)
    expect(lead).toMatchObject({ pax: 2 })
  })

  it("an agent can't open another agent's lead for editing", async () => {
    await seedUser('agent-a@example.com', 'Agent A', 'agent')
    const id = await seedLead({ name: 'Not Mine', agent: 'Agent B', status: 'New' })

    await signIn('agent-a@example.com', 'Agent A', 'uid-agent-a')
    renderApp(connection, `/leads/${id}/edit`)

    await waitFor(() => expect(screen.getByTestId('lead-edit-not-found')).toBeInTheDocument())
    expect(screen.queryByTestId('lead-edit-screen')).not.toBeInTheDocument()
  })
})
