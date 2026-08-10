import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  createUser,
  getUser,
  LEGACY_AGENTS_COLLECTION,
  migrateUserEmail,
  saveUser,
  subscribeToLegacyAgents,
  subscribeToUsers,
  updateUser,
  USERS_COLLECTION,
  type LegacyAgentRecord,
  type UserRecord,
} from '../app/lib/db/users'
import { adminDb, createTestFirebaseConnection, disposeTestFirebaseConnection, resetEmulators } from './helpers/emulator'
import type { FirebaseConnection } from '../app/lib/firebase'

let connection: FirebaseConnection

beforeEach(async () => {
  await resetEmulators()
  connection = createTestFirebaseConnection()
})

afterEach(async () => {
  await disposeTestFirebaseConnection(connection)
})

function waitFor<T>(subscribe: (onChange: (value: T) => void) => () => void, predicate: (value: T) => boolean): Promise<T> {
  return new Promise((resolve) => {
    const unsubscribe = subscribe((value) => {
      if (predicate(value)) {
        unsubscribe()
        resolve(value)
      }
    })
  })
}

describe('users db seam', () => {
  it('getUser returns null for a user document that does not exist', async () => {
    const user = await getUser(connection.db, 'nobody@example.com')
    expect(user).toBeNull()
  })

  it('createUser writes a new user document keyed by email, and getUser reads it back', async () => {
    await createUser(connection.db, 'agent@example.com', {
      email: 'agent@example.com',
      name: 'Agent Example',
      role: 'agent',
      status: 'active',
    })

    const snap = await adminDb.collection(USERS_COLLECTION).doc('agent@example.com').get()
    expect(snap.data()).toEqual({ email: 'agent@example.com', name: 'Agent Example', role: 'agent', status: 'active' })

    const user = await getUser(connection.db, 'agent@example.com')
    expect(user).toMatchObject({ _id: 'agent@example.com', name: 'Agent Example', role: 'agent' })
  })

  it('updateUser patches only the given fields, as used for role re-promotion and lastLogin', async () => {
    await adminDb.collection(USERS_COLLECTION).doc('admin@example.com').set({ email: 'admin@example.com', role: 'admin' })

    await updateUser(connection.db, 'admin@example.com', { role: 'superadmin' })

    const snap = await adminDb.collection(USERS_COLLECTION).doc('admin@example.com').get()
    expect(snap.data()).toMatchObject({ email: 'admin@example.com', role: 'superadmin' })
  })

  it('saveUser merges fields into an existing document without wiping unlisted fields', async () => {
    await adminDb
      .collection(USERS_COLLECTION)
      .doc('agent2@example.com')
      .set({ email: 'agent2@example.com', name: 'Old Name', uid: 'uid-1', createdAt: '2026-01-01' })

    await saveUser(connection.db, 'agent2@example.com', { name: 'New Name', role: 'agent', status: 'active' })

    const snap = await adminDb.collection(USERS_COLLECTION).doc('agent2@example.com').get()
    expect(snap.data()).toEqual({
      email: 'agent2@example.com',
      name: 'New Name',
      role: 'agent',
      status: 'active',
      uid: 'uid-1',
      createdAt: '2026-01-01',
    })
  })

  it('migrateUserEmail moves the document to a new email id and deletes the old one', async () => {
    await adminDb
      .collection(USERS_COLLECTION)
      .doc('old@example.com')
      .set({ email: 'old@example.com', name: 'Renamed Agent', uid: 'uid-2', role: 'agent', status: 'active' })

    await migrateUserEmail(connection.db, 'old@example.com', 'new@example.com', { name: 'Renamed Agent' })

    const oldSnap = await adminDb.collection(USERS_COLLECTION).doc('old@example.com').get()
    expect(oldSnap.exists).toBe(false)

    const newSnap = await adminDb.collection(USERS_COLLECTION).doc('new@example.com').get()
    expect(newSnap.data()).toMatchObject({
      email: 'new@example.com',
      name: 'Renamed Agent',
      role: 'agent',
      status: 'active',
      uid: '',
      lastLogin: '',
      previousEmail: 'old@example.com',
    })
  })

  it('migrateUserEmail falls back to a merge-save, not a delete, when the email is unchanged', async () => {
    await adminDb
      .collection(USERS_COLLECTION)
      .doc('same@example.com')
      .set({ email: 'same@example.com', name: 'Old Name', uid: 'uid-3' })

    await migrateUserEmail(connection.db, 'same@example.com', 'same@example.com', { name: 'New Name' })

    const snap = await adminDb.collection(USERS_COLLECTION).doc('same@example.com').get()
    expect(snap.exists).toBe(true)
    expect(snap.data()).toMatchObject({ email: 'same@example.com', name: 'New Name', uid: 'uid-3' })
  })

  it('subscribeToUsers streams every user with its email attached as _id', async () => {
    await adminDb.collection(USERS_COLLECTION).doc('a@example.com').set({ email: 'a@example.com', name: 'A' })

    const users = await waitFor<UserRecord[]>(
      (onChange) => subscribeToUsers(connection.db, onChange),
      (u) => u.length === 1,
    )
    expect(users[0]).toMatchObject({ _id: 'a@example.com', name: 'A' })
  })

  it('subscribeToLegacyAgents streams the legacy juara_agents collection read-only', async () => {
    const created = await adminDb.collection(LEGACY_AGENTS_COLLECTION).add({ name: 'Legacy Agent' })

    const agents = await waitFor<LegacyAgentRecord[]>(
      (onChange) => subscribeToLegacyAgents(connection.db, onChange),
      (a) => a.length === 1,
    )
    expect(agents[0]).toMatchObject({ _id: created.id, name: 'Legacy Agent' })
  })
})
