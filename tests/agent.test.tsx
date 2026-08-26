import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { USERS_COLLECTION } from '../app/lib/db/users'
import { LEADS_COLLECTION } from '../app/lib/db/leads'
import {
  adminAuth,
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

async function signIn(email: string, name: string, uid: string) {
  await signInEmulatedUser(connection, { uid, email, displayName: name })
}

function getUserDoc(email: string) {
  return adminDb.collection(USERS_COLLECTION).doc(email).get()
}

describe('agent screen — user approval & role management', () => {
  it('a pending access request created by the request-access flow appears and can be approved', async () => {
    await seedUser('super@example.com', 'Super Admin', 'superadmin')
    // A pending request exactly as the 02 request-access flow writes it.
    await seedUser('newbie@example.com', 'Newbie Agent', 'agent', 'pending')

    await signIn('super@example.com', 'Super Admin', 'uid-super')
    renderApp(connection, '/agent')
    await waitFor(() => expect(screen.getByTestId('agent-screen')).toBeInTheDocument())
    await waitFor(() => expect(screen.getByText('Newbie Agent')).toBeInTheDocument())

    fireEvent.click(screen.getByTestId('ag-approve-newbie@example.com'))

    await waitFor(async () => {
      const doc = await getUserDoc('newbie@example.com')
      expect(doc.data()?.status).toBe('active')
    })
    await waitFor(() => expect(screen.getByTestId('ag-toast')).toHaveTextContent(/diluluskan/))
  })

  it('approving a request grants the account access on its next login', async () => {
    await seedUser('super@example.com', 'Super Admin', 'superadmin')
    await seedUser('newbie@example.com', 'Newbie Agent', 'agent', 'pending')

    // First, approve as the superadmin.
    await signIn('super@example.com', 'Super Admin', 'uid-super')
    const adminView = renderApp(connection, '/agent')
    await waitFor(() => expect(screen.getByTestId('agent-screen')).toBeInTheDocument())
    await waitFor(() => expect(screen.getByText('Newbie Agent')).toBeInTheDocument())
    fireEvent.click(screen.getByTestId('ag-approve-newbie@example.com'))
    await waitFor(async () => {
      const doc = await getUserDoc('newbie@example.com')
      expect(doc.data()?.status).toBe('active')
    })

    // Unmount the superadmin view before the next render, otherwise both
    // trees are in the DOM and `screen` resolves to the stale shell.
    adminView.unmount()

    // Now sign in as the previously-pending account. The auth gate (02)
    // should let it reach the authenticated shell, proving approval took
    // effect for the next login.
    await signIn('newbie@example.com', 'Newbie Agent', 'uid-newbie')
    renderApp(connection, '/')
    await waitFor(() => expect(screen.getByTestId('app-shell')).toBeInTheDocument())
    expect(screen.getByTestId('shell-user-name').textContent).toBe('Newbie Agent')
  })

  it('rejecting a request marks the account inactive (does not grant access)', async () => {
    await seedUser('super@example.com', 'Super Admin', 'superadmin')
    await seedUser('rejected@example.com', 'Rejected One', 'agent', 'pending')

    await signIn('super@example.com', 'Super Admin', 'uid-super-reject')
    renderApp(connection, '/agent')
    await waitFor(() => expect(screen.getByTestId('agent-screen')).toBeInTheDocument())
    await waitFor(() => expect(screen.getByText('Rejected One')).toBeInTheDocument())

    fireEvent.click(screen.getByTestId('ag-reject-rejected@example.com'))
    await waitFor(() => expect(screen.getByTestId('ag-confirm-ok')).toBeInTheDocument())
    fireEvent.click(screen.getByTestId('ag-confirm-ok'))

    await waitFor(async () => {
      const doc = await getUserDoc('rejected@example.com')
      expect(doc.data()?.status).toBe('inactive')
    })
  })

  it('role changes are restricted to superadmin: an admin sees no approve/edit/toggle controls', async () => {
    await seedUser('admin@example.com', 'Admin One', 'admin')
    await seedUser('newbie@example.com', 'Newbie Agent', 'agent', 'pending')

    await signIn('admin@example.com', 'Admin One', 'uid-admin')
    renderApp(connection, '/agent')
    await waitFor(() => expect(screen.getByTestId('agent-screen')).toBeInTheDocument())
    // The pending user still appears (read-only view), but no controls render.
    await waitFor(() => expect(screen.getByText('Newbie Agent')).toBeInTheDocument())
    expect(screen.queryByTestId('ag-approve-newbie@example.com')).not.toBeInTheDocument()
    expect(screen.queryByTestId('ag-edit-newbie@example.com')).not.toBeInTheDocument()
    expect(screen.queryByTestId('ag-toggle-newbie@example.com')).not.toBeInTheDocument()
    expect(screen.queryByTestId('ag-add-btn')).not.toBeInTheDocument()
  })

  it('a superadmin can change a user role through the edit form, persisted via the db seam', async () => {
    await seedUser('super@example.com', 'Super Admin', 'superadmin')
    await seedUser('agent@example.com', 'Rookie Agent', 'agent')
    await seedUser('other@example.com', 'Phone Holder', 'agent')
    await adminDb.collection(USERS_COLLECTION).doc('agent@example.com').update({ phone: '60123456789' })

    await signIn('super@example.com', 'Super Admin', 'uid-super-role')
    renderApp(connection, '/agent')
    await waitFor(() => expect(screen.getByTestId('agent-screen')).toBeInTheDocument())
    await waitFor(() => expect(screen.getAllByText('Rookie Agent').length).toBeGreaterThan(0))

    fireEvent.click(screen.getByTestId('ag-edit-agent@example.com'))
    await waitFor(() => expect(screen.getByTestId('ag-form')).toBeInTheDocument())

    fireEvent.change(screen.getByLabelText('Peranan'), { target: { value: 'admin' } })
    fireEvent.click(screen.getByTestId('ag-form-save'))

    await waitFor(async () => {
      const doc = await getUserDoc('agent@example.com')
      expect(doc.data()?.role).toBe('admin')
    })
  })

  it('editing a user name re-points every lead holding the old agent name', async () => {
    await seedUser('super@example.com', 'Super Admin', 'superadmin')
    await seedUser('mover@example.com', 'Old Name', 'agent')
    await adminDb.collection(USERS_COLLECTION).doc('mover@example.com').update({ phone: '60123456789' })
    await adminDb.collection(LEADS_COLLECTION).add({ name: 'Lead A', agent: 'Old Name', status: 'New' })
    await adminDb.collection(LEADS_COLLECTION).add({ name: 'Lead B', agent: 'Old Name', status: 'New' })
    await adminDb.collection(LEADS_COLLECTION).add({ name: 'Lead C', agent: 'Someone Else', status: 'New' })

    await signIn('super@example.com', 'Super Admin', 'uid-super-rename')
    renderApp(connection, '/agent')
    await waitFor(() => expect(screen.getByTestId('agent-screen')).toBeInTheDocument())
    await waitFor(() => expect(screen.getAllByText('Old Name').length).toBeGreaterThan(0))

    fireEvent.click(screen.getByTestId('ag-edit-mover@example.com'))
    await waitFor(() => expect(screen.getByTestId('ag-form')).toBeInTheDocument())
    fireEvent.change(screen.getByLabelText('Nama penuh'), { target: { value: 'New Name' } })
    fireEvent.click(screen.getByTestId('ag-form-save'))

    await waitFor(async () => {
      const snap = await adminDb.collection(LEADS_COLLECTION).where('agent', '==', 'New Name').get()
      expect(snap.docs.length).toBe(2)
    })
    const leftover = await adminDb.collection(LEADS_COLLECTION).where('agent', '==', 'Old Name').get()
    expect(leftover.docs.length).toBe(0)
  })

  it('a superadmin can register a brand-new agent through the form', async () => {
    await seedUser('super@example.com', 'Super Admin', 'superadmin')

    await signIn('super@example.com', 'Super Admin', 'uid-super-add')
    renderApp(connection, '/agent')
    await waitFor(() => expect(screen.getByTestId('agent-screen')).toBeInTheDocument())

    fireEvent.click(screen.getByTestId('ag-add-btn'))
    await waitFor(() => expect(screen.getByTestId('ag-form')).toBeInTheDocument())
    fireEvent.change(screen.getByLabelText('E-mel'), { target: { value: 'fresh@example.com' } })
    fireEvent.change(screen.getByLabelText('Nama penuh'), { target: { value: 'Fresh Agent' } })
    fireEvent.change(screen.getByLabelText('No. WhatsApp'), { target: { value: '0123456789' } })
    fireEvent.change(screen.getByLabelText('Peranan'), { target: { value: 'agent' } })
    fireEvent.click(screen.getByTestId('ag-form-save'))

    await waitFor(async () => {
      const doc = await getUserDoc('fresh@example.com')
      expect(doc.exists).toBe(true)
      expect(doc.data()?.name).toBe('Fresh Agent')
      expect(doc.data()?.role).toBe('agent')
      expect(doc.data()?.status).toBe('active')
    })
  })

  it('a superadmin can toggle an active user to inactive and back', async () => {
    await seedUser('super@example.com', 'Super Admin', 'superadmin')
    await seedUser('flip@example.com', 'Flip Me', 'agent')

    await signIn('super@example.com', 'Super Admin', 'uid-super-flip')
    renderApp(connection, '/agent')
    await waitFor(() => expect(screen.getByTestId('agent-screen')).toBeInTheDocument())
    await waitFor(() => expect(screen.getAllByText('Flip Me').length).toBeGreaterThan(0))

    fireEvent.click(screen.getByTestId('ag-toggle-flip@example.com'))
    await waitFor(async () => {
      const doc = await getUserDoc('flip@example.com')
      expect(doc.data()?.status).toBe('inactive')
    })

    fireEvent.click(screen.getByTestId('ag-toggle-flip@example.com'))
    await waitFor(async () => {
      const doc = await getUserDoc('flip@example.com')
      expect(doc.data()?.status).toBe('active')
    })
  })

  it('access filter chips narrow the list to pending requests', async () => {
    await seedUser('super@example.com', 'Super Admin', 'superadmin')
    await seedUser('active1@example.com', 'Active One', 'agent')
    await seedUser('pend1@example.com', 'Pend One', 'agent', 'pending')

    await signIn('super@example.com', 'Super Admin', 'uid-super-filter')
    renderApp(connection, '/agent')
    await waitFor(() => expect(screen.getByTestId('agent-screen')).toBeInTheDocument())
    await waitFor(() => expect(screen.getAllByText('Active One').length).toBeGreaterThan(0))

    fireEvent.click(screen.getByTestId('ag-chip-pending'))
    await waitFor(() => expect(screen.getByText('Pend One')).toBeInTheDocument())
    expect(screen.queryByTestId('ag-toggle-active1@example.com')).not.toBeInTheDocument()
  })

  it('blocks saving a user with an invalid email', async () => {
    await seedUser('super@example.com', 'Super Admin', 'superadmin')

    await signIn('super@example.com', 'Super Admin', 'uid-super-invalid')
    renderApp(connection, '/agent')
    await waitFor(() => expect(screen.getByTestId('agent-screen')).toBeInTheDocument())

    fireEvent.click(screen.getByTestId('ag-add-btn'))
    await waitFor(() => expect(screen.getByTestId('ag-form')).toBeInTheDocument())
    fireEvent.change(screen.getByLabelText('E-mel'), { target: { value: 'not-an-email' } })
    fireEvent.change(screen.getByLabelText('Nama penuh'), { target: { value: 'Name' } })
    fireEvent.change(screen.getByLabelText('No. WhatsApp'), { target: { value: '0123456789' } })
    fireEvent.click(screen.getByTestId('ag-form-save'))

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/E-mel tidak sah/))
    const snap = await adminDb.collection(USERS_COLLECTION).get()
    // Only the superadmin seed doc exists; nothing was written.
    expect(snap.docs.length).toBe(1)
  })

  it('the nav link to /agent is present in the shell', async () => {
    await seedUser('super@example.com', 'Super Admin', 'superadmin')
    await signIn('super@example.com', 'Super Admin', 'uid-super-nav')
    renderApp(connection, '/')
    await waitFor(() => expect(screen.getByTestId('app-shell')).toBeInTheDocument())
    expect(screen.getByText('Urusan Agent')).toBeInTheDocument()
  })
})

// Silence the unused-import warning for adminAuth when not directly referenced.
void adminAuth
