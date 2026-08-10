import { addDoc, collection, deleteDoc, doc, onSnapshot, updateDoc, type Firestore, type Unsubscribe } from 'firebase/firestore'

export const CAMPAIGNS_COLLECTION = 'juara_campaigns'

/**
 * Legacy campaign-merge history. The current app only ever reads it (for
 * dedup context); no screen writes to it. Kept reachable read-only through
 * this module so a future write path still can't bypass the seam.
 */
export const CAMPAIGN_HISTORY_COLLECTION = 'juara_campaign_history'

/** A `juara_campaigns` document exactly as Firestore stores it, plus its document id. */
export interface CampaignRecord {
  _id: string
  [field: string]: unknown
}

export type CampaignInput = Record<string, unknown>

export interface CampaignHistoryRecord {
  _id: string
  [field: string]: unknown
}

export function subscribeToCampaigns(db: Firestore, onChange: (campaigns: CampaignRecord[]) => void): Unsubscribe {
  return onSnapshot(collection(db, CAMPAIGNS_COLLECTION), (snapshot) => {
    onChange(snapshot.docs.map((docSnap) => ({ ...docSnap.data(), _id: docSnap.id }) as CampaignRecord))
  })
}

export async function addCampaign(db: Firestore, data: CampaignInput): Promise<void> {
  await addDoc(collection(db, CAMPAIGNS_COLLECTION), data)
}

export async function updateCampaign(db: Firestore, id: string, patch: CampaignInput): Promise<void> {
  await updateDoc(doc(db, CAMPAIGNS_COLLECTION, id), patch)
}

export async function deleteCampaign(db: Firestore, id: string): Promise<void> {
  await deleteDoc(doc(db, CAMPAIGNS_COLLECTION, id))
}

export function subscribeToCampaignHistory(
  db: Firestore,
  onChange: (history: CampaignHistoryRecord[]) => void,
): Unsubscribe {
  return onSnapshot(collection(db, CAMPAIGN_HISTORY_COLLECTION), (snapshot) => {
    onChange(snapshot.docs.map((docSnap) => ({ ...docSnap.data(), _id: docSnap.id }) as CampaignHistoryRecord))
  })
}
