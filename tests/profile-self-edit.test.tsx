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

async function seedUser(email: string, name: string, role: 'agent' | 'admin', extra: Record<string, unknown> = {}) {
  await adminDb.collection(USERS_COLLECTION).doc(email).set({ email, name, role, status: 'active', ...extra })
}

async function seedLead(fields: Record<string, unknown>): Promise<void> {
  await adminDb.collection(LEADS_COLLECTION).add(fields)
}

async function signIn(email: string, name: string, uid: string) {
  await signInEmulatedUser(connection, { uid, email, displayName: name })
}

function getUserDoc(email: string) {
  return adminDb.collection(USERS_COLLECTION).doc(email).get()
}

describe('profile self-edit', () => {
  it('a user updates their own phone, branch, and photo, and the change persists and surfaces on the team leaderboard', async () => {
    // The signed-in agent starts with one branch/photo; a second agent is
    // seeded to guarantee the leaderboard renders a card for someone else
    // too (proving the edited values surface against a real roster).
    await seedUser('agent-a@example.com', 'Agent A', 'agent', {
      cawangan: 'JT HQ Kuala Lumpur',
      phone: '60123450000',
      photoURL: '',
      createdAt: '2023-01-15T00:00:00.000Z',
    })
    await seedUser('agent-b@example.com', 'Agent B', 'agent', { cawangan: 'JT Nibong Tebal' })
    await seedLead({ name: 'A Lead', agent: 'Agent A', status: 'New', createdAt: new Date() })

    await signIn('agent-a@example.com', 'Agent A', 'uid-a-edit')
    renderApp(connection, '/profile')
    await waitFor(() => expect(screen.getByTestId('profile-screen')).toBeInTheDocument())

    // The screen is self-only: it always shows the signed-in user's own
    // record. There is no way to view or target Agent B from here. Phone and
    // branch come from the users subscription, so wait for them to flow in.
    expect(screen.getByTestId('profile-email')).toHaveTextContent('agent-a@example.com')
    await waitFor(() => expect(screen.getByTestId('profile-phone')).toHaveTextContent('60123450000'))
    await waitFor(() => expect(screen.getByTestId('profile-cawangan')).toHaveTextContent('JT HQ Kuala Lumpur'))

    // --- Photo upload (via the storage seam, ticket 27) ---
    const fileInput = screen
      .getByTestId('profile-photo-file') as HTMLInputElement
    const photo = new File(['profile-bytes'], 'me.png', { type: 'image/png' })
    fireEvent.change(fileInput, { target: { files: [photo] } })

    await waitFor(async () => {
      const doc = await getUserDoc('agent-a@example.com')
      const url = doc.data()?.photoURL
      expect(typeof url).toBe('string')
      expect((url as string).length).toBeGreaterThan(0)
    })

    // The profile screen re-renders with the uploaded photo.
    await waitFor(() => expect(screen.getByTestId('profile-photo')).toBeInTheDocument())

    // --- Phone + branch edit ---
    fireEvent.click(screen.getByTestId('profile-edit'))
    await waitFor(() => expect(screen.getByTestId('profile-phone-input')).toBeInTheDocument())

    fireEvent.change(screen.getByLabelText('No. WhatsApp'), { target: { value: '0139876543' } })
    fireEvent.change(screen.getByLabelText('Cawangan'), { target: { value: 'JT Nibong Tebal' } })
    fireEvent.click(screen.getByTestId('profile-save'))

    await waitFor(async () => {
      const doc = await getUserDoc('agent-a@example.com')
      expect(doc.data()?.phone).toBe('60139876543')
      expect(doc.data()?.cawangan).toBe('JT Nibong Tebal')
    })

    // Edit mode closes after a successful save.
    await waitFor(() => expect(screen.queryByTestId('profile-phone-input')).not.toBeInTheDocument())
    await waitFor(() => expect(screen.getByTestId('profile-toast')).toHaveTextContent(/Profil dikemaskini/))

    // --- End-to-end: the persisted branch and photo now surface on the
    // team leaderboard (ticket 13), which reads `cawangan` and `photoURL`
    // off the same `juara_users` subscription. ---
    renderApp(connection, '/team')
    await waitFor(() => expect(screen.getByTestId('agent-card-Agent A')).toBeInTheDocument())
    const cardA = screen.getByTestId('agent-card-Agent A')
    expect(cardA.querySelector('.sub')).toHaveTextContent('JT Nibong Tebal')
    // TeamAvatar renders an <img class="av-img"> when photoURL is set.
    expect(cardA.querySelector('img.av-img')).not.toBeNull()
  })

  it('a user cannot edit another user profile fields from this screen — writes land only on the signed-in user document', async () => {
    await seedUser('agent-a@example.com', 'Agent A', 'agent', {
      cawangan: 'JT HQ Kuala Lumpur',
      phone: '60123450000',
    })
    await seedUser('agent-b@example.com', 'Agent B', 'agent', {
      cawangan: 'JT Nibong Tebal',
      phone: '60199900000',
    })

    await signIn('agent-a@example.com', 'Agent A', 'uid-a-isolation')
    renderApp(connection, '/profile')
    await waitFor(() => expect(screen.getByTestId('profile-screen')).toBeInTheDocument())

    // The screen renders Agent A's own record only — Agent B's data never
    // appears on this screen, and there is no input/select/listing that
    // could redirect a save to Agent B's document. Phone/branch arrive via
    // the users subscription, so wait for them.
    expect(screen.getByTestId('profile-email')).toHaveTextContent('agent-a@example.com')
    await waitFor(() => expect(screen.getByTestId('profile-phone')).toHaveTextContent('60123450000'))
    await waitFor(() => expect(screen.getByTestId('profile-cawangan')).toHaveTextContent('JT HQ Kuala Lumpur'))
    expect(screen.queryByText('Agent B')).not.toBeInTheDocument()
    expect(screen.queryByText('agent-b@example.com')).not.toBeInTheDocument()

    // Edit and save a new phone/branch as Agent A.
    fireEvent.click(screen.getByTestId('profile-edit'))
    await waitFor(() => expect(screen.getByTestId('profile-phone-input')).toBeInTheDocument())
    fireEvent.change(screen.getByLabelText('No. WhatsApp'), { target: { value: '0131112222' } })
    fireEvent.change(screen.getByLabelText('Cawangan'), { target: { value: 'JT Kuching' } })
    fireEvent.click(screen.getByTestId('profile-save'))

    await waitFor(async () => {
      const a = await getUserDoc('agent-a@example.com')
      expect(a.data()?.phone).toBe('60131112222')
      expect(a.data()?.cawangan).toBe('JT Kuching')
    })

    // Agent B's document is untouched — the self-edit screen has no path
    // by which it could have written to it.
    const b = await getUserDoc('agent-b@example.com')
    expect(b.data()?.phone).toBe('60199900000')
    expect(b.data()?.cawangan).toBe('JT Nibong Tebal')
  })

  it('a phone shorter than 10 digits blocks the save and writes nothing', async () => {
    await seedUser('agent-a@example.com', 'Agent A', 'agent', {
      cawangan: 'JT HQ Kuala Lumpur',
      phone: '60123450000',
    })
    await signIn('agent-a@example.com', 'Agent A', 'uid-a-validation')
    renderApp(connection, '/profile')
    await waitFor(() => expect(screen.getByTestId('profile-screen')).toBeInTheDocument())
    // Wait for the users subscription to deliver the phone before entering
    // edit mode, so the input is seeded deterministically.
    await waitFor(() => expect(screen.getByTestId('profile-phone')).toHaveTextContent('60123450000'))

    fireEvent.click(screen.getByTestId('profile-edit'))
    await waitFor(() => expect(screen.getByTestId('profile-phone-input')).toBeInTheDocument())
    fireEvent.change(screen.getByLabelText('No. WhatsApp'), { target: { value: '123' } })
    fireEvent.change(screen.getByLabelText('Cawangan'), { target: { value: 'JT Kuching' } })
    fireEvent.click(screen.getByTestId('profile-save'))

    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(/tidak lengkap/),
    )

    // Nothing was written — the original phone/branch remain.
    const doc = await getUserDoc('agent-a@example.com')
    expect(doc.data()?.phone).toBe('60123450000')
    expect(doc.data()?.cawangan).toBe('JT HQ Kuala Lumpur')
    // Still in edit mode.
    expect(screen.getByTestId('profile-phone-input')).toBeInTheDocument()
  })

  it('removing the profile photo clears photoURL on the user document', async () => {
    // Seed a user with a photoURL already set (a download-URL-shaped string
    // the `removeProfilePhoto` path will attempt to DELETE; the storage
    // emulator returns 404 for the non-existent object, which the handler
    // swallows — the Firestore clear is what matters and is asserted here).
    // This avoids the storage-upload race that flaked under full-suite
    // parallel storage contention; the upload path itself is exercised by
    // the first test and the packages test suite.
    await seedUser('agent-a@example.com', 'Agent A', 'agent', {
      cawangan: 'JT HQ Kuala Lumpur',
      photoURL: 'http://127.0.0.1:9199/v0/b/demo-juara-crm-test.appspot.com/o/profiles%2Fseeded_photo.png?alt=media&token=seeded',
    })
    await signIn('agent-a@example.com', 'Agent A', 'uid-a-remove')
    renderApp(connection, '/profile')
    await waitFor(() => expect(screen.getByTestId('profile-screen')).toBeInTheDocument())
    await waitFor(() => expect(screen.getByTestId('profile-photo')).toBeInTheDocument())

    fireEvent.click(screen.getByTestId('profile-photo-remove'))

    await waitFor(async () => {
      const doc = await getUserDoc('agent-a@example.com')
      expect(doc.data()?.photoURL).toBe('')
    })
    await waitFor(() => expect(screen.queryByTestId('profile-photo')).not.toBeInTheDocument())
    await waitFor(() => expect(screen.getByTestId('profile-toast')).toHaveTextContent(/dibuang/))
  })
})
