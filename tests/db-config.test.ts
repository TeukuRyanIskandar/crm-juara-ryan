import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  CONFIG_COLLECTION,
  saveStateAssignments,
  saveTargets,
  subscribeToPackageAssignments,
  subscribeToStateAssignments,
  subscribeToTargets,
  type ConfigInput,
} from '../app/lib/db/config'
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

describe('config db seam', () => {
  it('saveTargets overwrites the targets document with the exact given shape', async () => {
    await saveTargets(connection.db, { pax: 150, leads: 3000, sales: 600000, spend: 15000 })

    const snap = await adminDb.collection(CONFIG_COLLECTION).doc('targets').get()
    expect(snap.data()).toEqual({ pax: 150, leads: 3000, sales: 600000, spend: 15000 })
  })

  it('subscribeToTargets streams the targets document, and null when it does not exist', async () => {
    const values = await waitFor<ConfigInput | null>(
      (onChange) => subscribeToTargets(connection.db, onChange),
      () => true,
    )
    expect(values).toBeNull()

    await adminDb.collection(CONFIG_COLLECTION).doc('targets').set({ pax: 101, leads: 2040, sales: 500000, spend: 11700 })

    const populated = await waitFor<ConfigInput | null>(
      (onChange) => subscribeToTargets(connection.db, onChange),
      (v) => v !== null,
    )
    expect(populated).toEqual({ pax: 101, leads: 2040, sales: 500000, spend: 11700 })
  })

  it('saveStateAssignments overwrites the state_assignments document', async () => {
    await saveStateAssignments(connection.db, { Izzati: ['Selangor'], Aina: ['ALL'] })

    const snap = await adminDb.collection(CONFIG_COLLECTION).doc('state_assignments').get()
    expect(snap.data()).toEqual({ Izzati: ['Selangor'], Aina: ['ALL'] })
  })

  it('subscribeToStateAssignments streams the state_assignments document', async () => {
    await adminDb.collection(CONFIG_COLLECTION).doc('state_assignments').set({ Nadrah: ['Kedah'] })

    const assignments = await waitFor<ConfigInput | null>(
      (onChange) => subscribeToStateAssignments(connection.db, onChange),
      (v) => v !== null,
    )
    expect(assignments).toEqual({ Nadrah: ['Kedah'] })
  })

  it('subscribeToPackageAssignments streams the legacy assignments document read-only', async () => {
    await adminDb.collection(CONFIG_COLLECTION).doc('assignments').set({ 'Umrah 9H7M': ['Izzati'] })

    const assignments = await waitFor<ConfigInput | null>(
      (onChange) => subscribeToPackageAssignments(connection.db, onChange),
      (v) => v !== null,
    )
    expect(assignments).toEqual({ 'Umrah 9H7M': ['Izzati'] })
  })
})
