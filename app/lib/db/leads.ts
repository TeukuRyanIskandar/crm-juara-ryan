import { addDoc, collection, deleteDoc, doc, onSnapshot, updateDoc, type Firestore, type Unsubscribe } from 'firebase/firestore'

export const LEADS_COLLECTION = 'juara_leads'

/**
 * A `juara_leads` document exactly as Firestore stores it, plus its document id.
 * Field names are not enumerated here: the collection has no fixed schema in
 * production, and this migration makes no schema changes to it.
 */
export interface LeadRecord {
  _id: string
  [field: string]: unknown
}

export type LeadInput = Record<string, unknown>

/** Streams every document in `juara_leads`, including soft-deleted (trashed) ones. */
export function subscribeToLeads(db: Firestore, onChange: (leads: LeadRecord[]) => void): Unsubscribe {
  return onSnapshot(collection(db, LEADS_COLLECTION), (snapshot) => {
    onChange(snapshot.docs.map((docSnap) => ({ ...docSnap.data(), _id: docSnap.id }) as LeadRecord))
  })
}

export async function addLead(db: Firestore, data: LeadInput): Promise<void> {
  await addDoc(collection(db, LEADS_COLLECTION), data)
}

/** Also how a soft-deleted lead is restored: pass `{ deleted: false }`. */
export async function updateLead(db: Firestore, id: string, patch: LeadInput): Promise<void> {
  await updateDoc(doc(db, LEADS_COLLECTION, id), patch)
}

export async function deleteLead(db: Firestore, id: string): Promise<void> {
  await deleteDoc(doc(db, LEADS_COLLECTION, id))
}
