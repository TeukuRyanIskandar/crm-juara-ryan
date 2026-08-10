import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Firestore } from 'firebase/firestore'
import {
  addPackage,
  deletePackage,
  PACKAGES_COLLECTION,
  subscribeToPackages,
  updatePackage,
  type PackageRecord,
} from '../app/lib/db/packages'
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

function waitForPackages(db: Firestore, predicate: (packages: PackageRecord[]) => boolean): Promise<PackageRecord[]> {
  return new Promise((resolve) => {
    const unsubscribe = subscribeToPackages(db, (packages) => {
      if (predicate(packages)) {
        unsubscribe()
        resolve(packages)
      }
    })
  })
}

describe('packages db seam', () => {
  it('addPackage writes a document with the exact given shape', async () => {
    await addPackage(connection.db, { name: 'Umrah 9H7M', price: 4500 })

    const snapshot = await adminDb.collection(PACKAGES_COLLECTION).get()
    expect(snapshot.docs[0].data()).toEqual({ name: 'Umrah 9H7M', price: 4500 })
  })

  it('subscribeToPackages streams every package with its id attached as _id', async () => {
    const created = await adminDb.collection(PACKAGES_COLLECTION).add({ name: 'Umrah 12H', price: 6000 })

    const packages = await waitForPackages(connection.db, (p) => p.length === 1)
    expect(packages[0]).toMatchObject({ _id: created.id, name: 'Umrah 12H', price: 6000 })
  })

  it('updatePackage patches only the given fields, as used after an image upload', async () => {
    const ref = await adminDb.collection(PACKAGES_COLLECTION).add({ name: 'Umrah 9H7M', price: 4500 })

    await updatePackage(connection.db, ref.id, { img: 'https://example.com/pkg.jpg' })

    const snap = await ref.get()
    expect(snap.data()).toMatchObject({ name: 'Umrah 9H7M', price: 4500, img: 'https://example.com/pkg.jpg' })
  })

  it('deletePackage permanently removes the document', async () => {
    const ref = await adminDb.collection(PACKAGES_COLLECTION).add({ name: 'Umrah 9H7M', price: 4500 })

    await deletePackage(connection.db, ref.id)

    const snap = await ref.get()
    expect(snap.exists).toBe(false)
  })
})
