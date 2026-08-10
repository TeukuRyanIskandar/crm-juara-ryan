import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  setDoc,
  updateDoc,
  writeBatch,
  type Firestore,
  type Unsubscribe,
} from 'firebase/firestore'

export const USERS_COLLECTION = 'juara_users'

/**
 * Predates `juara_users` and was never migrated into it. Restructuring or
 * removing it is explicitly out of scope for this migration (see spec.md) —
 * kept reachable read-only through this module, as-is.
 */
export const LEGACY_AGENTS_COLLECTION = 'juara_agents'

/** A `juara_users` document exactly as Firestore stores it, keyed by email as its document id. */
export interface UserRecord {
  _id: string
  [field: string]: unknown
}

export type UserInput = Record<string, unknown>

export interface LegacyAgentRecord {
  _id: string
  [field: string]: unknown
}

export async function getUser(db: Firestore, email: string): Promise<UserRecord | null> {
  const snap = await getDoc(doc(db, USERS_COLLECTION, email))
  return snap.exists() ? ({ ...snap.data(), _id: snap.id } as UserRecord) : null
}

/** Creates a new user document, overwriting whatever (if anything) was there. */
export async function createUser(db: Firestore, email: string, data: UserInput): Promise<void> {
  await setDoc(doc(db, USERS_COLLECTION, email), data)
}

export async function updateUser(db: Firestore, email: string, patch: UserInput): Promise<void> {
  await updateDoc(doc(db, USERS_COLLECTION, email), patch)
}

/** Merges `data` into the user document, preserving fields not listed in `data` (e.g. `uid`, `createdAt`). */
export async function saveUser(db: Firestore, email: string, data: UserInput): Promise<void> {
  await setDoc(doc(db, USERS_COLLECTION, email), { ...data, email }, { merge: true })
}

/**
 * Moves a user's document to a new email id, since email is the document id
 * in `juara_users`. Preserves fields already on the old document, merging
 * `data` on top, and stamps the rename bookkeeping fields the legacy app
 * relies on (`previousEmail`, cleared `uid`/`lastLogin` so the renamed
 * account re-links on next Google sign-in).
 */
export async function migrateUserEmail(
  db: Firestore,
  oldEmail: string,
  newEmail: string,
  data: UserInput,
): Promise<void> {
  // Same document id both sides: a batch's `set` + `delete` against the same
  // key would resolve to the delete winning, erasing the document. Fall back
  // to a plain merge-save instead, matching the legacy app's own guard.
  if (oldEmail === newEmail) {
    await saveUser(db, newEmail, data)
    return
  }

  const oldRef = doc(db, USERS_COLLECTION, oldEmail)
  const newRef = doc(db, USERS_COLLECTION, newEmail)
  const oldSnap = await getDoc(oldRef)
  const base = oldSnap.exists() ? oldSnap.data() : {}

  const batch = writeBatch(db)
  batch.set(
    newRef,
    {
      ...base,
      ...data,
      email: newEmail,
      uid: '',
      lastLogin: '',
      previousEmail: oldEmail,
      emailChangedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    { merge: true },
  )
  batch.delete(oldRef)
  await batch.commit()
}

export function subscribeToUsers(db: Firestore, onChange: (users: UserRecord[]) => void): Unsubscribe {
  return onSnapshot(collection(db, USERS_COLLECTION), (snapshot) => {
    onChange(snapshot.docs.map((docSnap) => ({ ...docSnap.data(), _id: docSnap.id }) as UserRecord))
  })
}

export function subscribeToLegacyAgents(
  db: Firestore,
  onChange: (agents: LegacyAgentRecord[]) => void,
): Unsubscribe {
  return onSnapshot(collection(db, LEGACY_AGENTS_COLLECTION), (snapshot) => {
    onChange(snapshot.docs.map((docSnap) => ({ ...docSnap.data(), _id: docSnap.id }) as LegacyAgentRecord))
  })
}
