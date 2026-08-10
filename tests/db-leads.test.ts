import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Firestore } from 'firebase/firestore'
import { addLead, deleteLead, LEADS_COLLECTION, subscribeToLeads, updateLead, type LeadRecord } from '../app/lib/db/leads'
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

function waitForLeads(db: Firestore, predicate: (leads: LeadRecord[]) => boolean): Promise<LeadRecord[]> {
  return new Promise((resolve) => {
    const unsubscribe = subscribeToLeads(db, (leads) => {
      if (predicate(leads)) {
        unsubscribe()
        resolve(leads)
      }
    })
  })
}

describe('leads db seam', () => {
  it('addLead writes a document readable by a raw Firestore client with the same field shape', async () => {
    await addLead(connection.db, { name: 'Ali', negeri: 'Selangor', agent: 'Izzati', status: 'New', value: 0 })

    const snapshot = await adminDb.collection(LEADS_COLLECTION).get()
    expect(snapshot.size).toBe(1)
    expect(snapshot.docs[0].data()).toEqual({
      name: 'Ali',
      negeri: 'Selangor',
      agent: 'Izzati',
      status: 'New',
      value: 0,
    })
  })

  it('subscribeToLeads streams every lead document with its Firestore id attached as _id', async () => {
    const created = await adminDb.collection(LEADS_COLLECTION).add({ name: 'Ain', status: 'New' })

    const leads = await waitForLeads(connection.db, (l) => l.length === 1)
    expect(leads[0]).toMatchObject({ _id: created.id, name: 'Ain', status: 'New' })
  })

  it('updateLead patches only the given fields, leaving the rest untouched', async () => {
    const ref = await adminDb.collection(LEADS_COLLECTION).add({ name: 'Bakri', status: 'New', agent: 'Nadrah' })

    await updateLead(connection.db, ref.id, { status: 'Contacted' })

    const snap = await ref.get()
    expect(snap.data()).toMatchObject({ name: 'Bakri', status: 'Contacted', agent: 'Nadrah' })
  })

  it('updateLead can restore a soft-deleted lead by clearing the deleted flag, same as the legacy recycle bin', async () => {
    const ref = await adminDb
      .collection(LEADS_COLLECTION)
      .add({ name: 'Chong', status: 'Lost', deleted: true, deletedAt: '2026-01-01' })

    await updateLead(connection.db, ref.id, { deleted: false })

    const snap = await ref.get()
    expect(snap.data()?.deleted).toBe(false)
  })

  it('deleteLead permanently purges the document', async () => {
    const ref = await adminDb.collection(LEADS_COLLECTION).add({ name: 'Dara', status: 'Lost', deleted: true })

    await deleteLead(connection.db, ref.id)

    const snap = await ref.get()
    expect(snap.exists).toBe(false)
  })
})
