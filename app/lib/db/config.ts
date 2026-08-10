import { doc, onSnapshot, setDoc, type Firestore, type Unsubscribe } from 'firebase/firestore'

export const CONFIG_COLLECTION = 'juara_config'

/** A `juara_config` document exactly as Firestore stores it. `null` when the document doesn't exist. */
export type ConfigInput = Record<string, unknown>

export function subscribeToTargets(db: Firestore, onChange: (targets: ConfigInput | null) => void): Unsubscribe {
  return onSnapshot(doc(db, CONFIG_COLLECTION, 'targets'), (snap) => {
    onChange(snap.exists() ? snap.data() : null)
  })
}

export async function saveTargets(db: Firestore, data: ConfigInput): Promise<void> {
  await setDoc(doc(db, CONFIG_COLLECTION, 'targets'), data)
}

export function subscribeToStateAssignments(
  db: Firestore,
  onChange: (assignments: ConfigInput | null) => void,
): Unsubscribe {
  return onSnapshot(doc(db, CONFIG_COLLECTION, 'state_assignments'), (snap) => {
    onChange(snap.exists() ? snap.data() : null)
  })
}

export async function saveStateAssignments(db: Firestore, data: ConfigInput): Promise<void> {
  await setDoc(doc(db, CONFIG_COLLECTION, 'state_assignments'), data)
}

/**
 * `juara_config/assignments` is a legacy package-assignment document the
 * current app only ever reads (for the Apps Script snippet generator) and
 * never writes. Kept reachable read-only through this module, as-is, per the
 * migration spec.
 */
export function subscribeToPackageAssignments(
  db: Firestore,
  onChange: (assignments: ConfigInput | null) => void,
): Unsubscribe {
  return onSnapshot(doc(db, CONFIG_COLLECTION, 'assignments'), (snap) => {
    onChange(snap.exists() ? snap.data() : null)
  })
}
