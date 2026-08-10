import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { BOOTSTRAP_ADMIN_EMAIL } from '../app/lib/auth/constants'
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

describe('sign-in gate', () => {
  it('lands an approved active account inside the authenticated shell', async () => {
    await adminDb.collection(USERS_COLLECTION).doc('agent@example.com').set({
      email: 'agent@example.com',
      name: 'Agent Example',
      role: 'agent',
      status: 'active',
    })

    renderApp(connection, '/')
    await signInEmulatedUser(connection, {
      uid: 'uid-agent-1',
      email: 'agent@example.com',
      displayName: 'Agent Example',
    })

    await waitFor(() => expect(screen.getByTestId('app-shell')).toBeInTheDocument())
    expect(screen.getByText('Agent Example')).toBeInTheDocument()
  })

  it('self-provisions the bootstrap-admin account as superadmin on first login', async () => {
    renderApp(connection, '/')
    await signInEmulatedUser(connection, {
      uid: 'uid-bootstrap-1',
      email: BOOTSTRAP_ADMIN_EMAIL,
      displayName: 'Bootstrap Admin',
    })

    await waitFor(() => expect(screen.getByTestId('app-shell')).toBeInTheDocument())

    const snap = await adminDb.collection(USERS_COLLECTION).doc(BOOTSTRAP_ADMIN_EMAIL).get()
    expect(snap.exists).toBe(true)
    expect(snap.data()?.role).toBe('superadmin')
  })

  it('re-promotes the bootstrap-admin account to superadmin on every login', async () => {
    await adminDb.collection(USERS_COLLECTION).doc(BOOTSTRAP_ADMIN_EMAIL).set({
      email: BOOTSTRAP_ADMIN_EMAIL,
      name: 'Bootstrap Admin',
      role: 'admin',
      status: 'active',
    })

    renderApp(connection, '/')
    await signInEmulatedUser(connection, {
      uid: 'uid-bootstrap-2',
      email: BOOTSTRAP_ADMIN_EMAIL,
      displayName: 'Bootstrap Admin',
    })

    await waitFor(() => expect(screen.getByTestId('app-shell')).toBeInTheDocument())

    const snap = await adminDb.collection(USERS_COLLECTION).doc(BOOTSTRAP_ADMIN_EMAIL).get()
    expect(snap.data()?.role).toBe('superadmin')
  })

  it('does not let a pending account reach the app shell', async () => {
    await adminDb.collection(USERS_COLLECTION).doc('pending@example.com').set({
      email: 'pending@example.com',
      name: 'Pending Person',
      role: 'agent',
      status: 'pending',
    })

    renderApp(connection, '/')
    await signInEmulatedUser(connection, {
      uid: 'uid-pending-1',
      email: 'pending@example.com',
      displayName: 'Pending Person',
    })

    await waitFor(() => expect(screen.getByTestId('gate-message')).toBeInTheDocument())
    expect(screen.queryByTestId('app-shell')).not.toBeInTheDocument()
    expect(connection.auth.currentUser).toBeNull()
  })

  it('does not let an inactive account reach the app shell', async () => {
    await adminDb.collection(USERS_COLLECTION).doc('inactive@example.com').set({
      email: 'inactive@example.com',
      name: 'Inactive Person',
      role: 'agent',
      status: 'inactive',
    })

    renderApp(connection, '/')
    await signInEmulatedUser(connection, {
      uid: 'uid-inactive-1',
      email: 'inactive@example.com',
      displayName: 'Inactive Person',
    })

    await waitFor(() => expect(screen.getByTestId('gate-message')).toBeInTheDocument())
    expect(screen.queryByTestId('app-shell')).not.toBeInTheDocument()
    expect(connection.auth.currentUser).toBeNull()
  })

  it('routes an unrecognized account to the request-access flow instead of the app shell', async () => {
    renderApp(connection, '/')
    await signInEmulatedUser(connection, {
      uid: 'uid-unknown-1',
      email: 'unknown@example.com',
      displayName: 'Unknown Person',
    })

    await waitFor(() => expect(screen.getByTestId('request-access-form')).toBeInTheDocument())
    expect(screen.queryByTestId('app-shell')).not.toBeInTheDocument()

    const snap = await adminDb.collection(USERS_COLLECTION).doc('unknown@example.com').get()
    expect(snap.exists).toBe(false)
  })

  it('persists a submitted access request as a pending user doc', async () => {
    renderApp(connection, '/')
    await signInEmulatedUser(connection, {
      uid: 'uid-unknown-2',
      email: 'newagent@example.com',
      displayName: 'New Agent',
    })

    await waitFor(() => expect(screen.getByTestId('request-access-form')).toBeInTheDocument())

    fireEvent.change(screen.getByLabelText('Nama penuh'), { target: { value: 'New Agent' } })
    fireEvent.change(screen.getByLabelText('No. WhatsApp'), { target: { value: '0123456789' } })
    fireEvent.click(screen.getByRole('button', { name: 'Mohon Akses' }))

    await waitFor(() => expect(screen.getByTestId('gate-message')).toBeInTheDocument())
    expect(screen.getByText('Permintaan dihantar')).toBeInTheDocument()

    const snap = await adminDb.collection(USERS_COLLECTION).doc('newagent@example.com').get()
    expect(snap.exists).toBe(true)
    expect(snap.data()).toMatchObject({
      email: 'newagent@example.com',
      name: 'New Agent',
      phone: '60123456789',
      role: 'agent',
      status: 'pending',
    })
  })

  it('rejects a request-access submission with an invalid phone number', async () => {
    renderApp(connection, '/')
    await signInEmulatedUser(connection, {
      uid: 'uid-unknown-3',
      email: 'badphone@example.com',
      displayName: 'Bad Phone',
    })

    await waitFor(() => expect(screen.getByTestId('request-access-form')).toBeInTheDocument())

    fireEvent.change(screen.getByLabelText('Nama penuh'), { target: { value: 'Bad Phone' } })
    fireEvent.change(screen.getByLabelText('No. WhatsApp'), { target: { value: '123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Mohon Akses' }))

    await waitFor(() =>
      expect(screen.getByText('Sila isi No. WhatsApp yang sah (cth: 60123456789).')).toBeInTheDocument(),
    )
    expect(screen.getByTestId('request-access-form')).toBeInTheDocument()

    const snap = await adminDb.collection(USERS_COLLECTION).doc('badphone@example.com').get()
    expect(snap.exists).toBe(false)
  })
})
