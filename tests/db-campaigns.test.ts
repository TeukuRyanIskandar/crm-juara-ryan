import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Firestore } from 'firebase/firestore'
import {
  addCampaign,
  CAMPAIGN_HISTORY_COLLECTION,
  CAMPAIGNS_COLLECTION,
  deleteCampaign,
  subscribeToCampaignHistory,
  subscribeToCampaigns,
  updateCampaign,
  type CampaignHistoryRecord,
  type CampaignRecord,
} from '../app/lib/db/campaigns'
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

function waitForCampaigns(db: Firestore, predicate: (campaigns: CampaignRecord[]) => boolean): Promise<CampaignRecord[]> {
  return new Promise((resolve) => {
    const unsubscribe = subscribeToCampaigns(db, (campaigns) => {
      if (predicate(campaigns)) {
        unsubscribe()
        resolve(campaigns)
      }
    })
  })
}

function waitForCampaignHistory(
  db: Firestore,
  predicate: (history: CampaignHistoryRecord[]) => boolean,
): Promise<CampaignHistoryRecord[]> {
  return new Promise((resolve) => {
    const unsubscribe = subscribeToCampaignHistory(db, (history) => {
      if (predicate(history)) {
        unsubscribe()
        resolve(history)
      }
    })
  })
}

describe('campaigns db seam', () => {
  it('addCampaign writes a document with the exact given shape', async () => {
    await addCampaign(connection.db, { name: 'Raya Promo', spend: 1200 })

    const snapshot = await adminDb.collection(CAMPAIGNS_COLLECTION).get()
    expect(snapshot.docs[0].data()).toEqual({ name: 'Raya Promo', spend: 1200 })
  })

  it('subscribeToCampaigns streams every campaign with its id attached as _id', async () => {
    const created = await adminDb.collection(CAMPAIGNS_COLLECTION).add({ name: 'Merdeka Promo', spend: 800 })

    const campaigns = await waitForCampaigns(connection.db, (c) => c.length === 1)
    expect(campaigns[0]).toMatchObject({ _id: created.id, name: 'Merdeka Promo', spend: 800 })
  })

  it('updateCampaign patches only the given fields', async () => {
    const ref = await adminDb.collection(CAMPAIGNS_COLLECTION).add({ name: 'Raya Promo', spend: 1200 })

    await updateCampaign(connection.db, ref.id, { spend: 1500 })

    const snap = await ref.get()
    expect(snap.data()).toMatchObject({ name: 'Raya Promo', spend: 1500 })
  })

  it('deleteCampaign permanently removes the document', async () => {
    const ref = await adminDb.collection(CAMPAIGNS_COLLECTION).add({ name: 'Raya Promo', spend: 1200 })

    await deleteCampaign(connection.db, ref.id)

    const snap = await ref.get()
    expect(snap.exists).toBe(false)
  })

  it('subscribeToCampaignHistory streams the legacy history collection read-only', async () => {
    const created = await adminDb.collection(CAMPAIGN_HISTORY_COLLECTION).add({ mergedFrom: 'Raya Promo (dup)' })

    const history = await waitForCampaignHistory(connection.db, (h) => h.length === 1)
    expect(history[0]).toMatchObject({ _id: created.id, mergedFrom: 'Raya Promo (dup)' })
  })
})
