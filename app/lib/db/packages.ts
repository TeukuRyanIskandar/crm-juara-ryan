import { addDoc, collection, deleteDoc, doc, onSnapshot, updateDoc, type Firestore, type Unsubscribe } from 'firebase/firestore'

export const PACKAGES_COLLECTION = 'juara_packages'

/** A `juara_packages` document exactly as Firestore stores it, plus its document id. */
export interface PackageRecord {
  _id: string
  [field: string]: unknown
}

export type PackageInput = Record<string, unknown>

export function subscribeToPackages(db: Firestore, onChange: (packages: PackageRecord[]) => void): Unsubscribe {
  return onSnapshot(collection(db, PACKAGES_COLLECTION), (snapshot) => {
    onChange(snapshot.docs.map((docSnap) => ({ ...docSnap.data(), _id: docSnap.id }) as PackageRecord))
  })
}

export async function addPackage(db: Firestore, data: PackageInput): Promise<void> {
  await addDoc(collection(db, PACKAGES_COLLECTION), data)
}

/** Also how a package's `img` field is set after a Storage upload completes. */
export async function updatePackage(db: Firestore, id: string, patch: PackageInput): Promise<void> {
  await updateDoc(doc(db, PACKAGES_COLLECTION, id), patch)
}

export async function deletePackage(db: Firestore, id: string): Promise<void> {
  await deleteDoc(doc(db, PACKAGES_COLLECTION, id))
}
