import { deleteApp } from 'firebase/app'
import { connectAuthEmulator, signInWithCustomToken } from 'firebase/auth'
import { connectFirestoreEmulator } from 'firebase/firestore'
import { connectStorageEmulator } from 'firebase/storage'
import { initializeApp as initializeAdminApp } from 'firebase-admin/app'
import { getAuth as getAdminAuth } from 'firebase-admin/auth'
import { getFirestore as getAdminFirestore } from 'firebase-admin/firestore'
import { getStorage as getAdminStorage } from 'firebase-admin/storage'
import { createFirebaseConnection, type FirebaseConnection } from '../../app/lib/firebase'

// 8080 is taken by an unrelated local process on some dev machines; the
// Firestore emulator runs on 8085 instead (see firebase.json).
const FIRESTORE_HOST = process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8085'
const AUTH_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST ?? '127.0.0.1:9099'
const STORAGE_HOST = process.env.FIREBASE_STORAGE_EMULATOR_HOST ?? '127.0.0.1:9199'
export const EMULATOR_PROJECT_ID = process.env.GCLOUD_PROJECT ?? 'demo-juara-crm-test'

const adminApp = initializeAdminApp({ projectId: EMULATOR_PROJECT_ID, storageBucket: `${EMULATOR_PROJECT_ID}.appspot.com` })
export const adminAuth = getAdminAuth(adminApp)
export const adminDb = getAdminFirestore(adminApp)
export const adminStorage = getAdminStorage(adminApp)

let connectionCounter = 0

export function createTestFirebaseConnection(): FirebaseConnection {
  const [firestoreHostname, firestorePort] = FIRESTORE_HOST.split(':')
  const connection = createFirebaseConnection(
    {
      apiKey: 'test-api-key',
      authDomain: `${EMULATOR_PROJECT_ID}.firebaseapp.com`,
      projectId: EMULATOR_PROJECT_ID,
      storageBucket: `${EMULATOR_PROJECT_ID}.appspot.com`,
      messagingSenderId: 'test-sender-id',
      appId: 'test-app-id',
    },
    `test-app-${connectionCounter++}`,
  )

  connectAuthEmulator(connection.auth, `http://${AUTH_HOST}`, { disableWarnings: true })
  connectFirestoreEmulator(connection.db, firestoreHostname, Number(firestorePort))
  const [storageHostname, storagePort] = STORAGE_HOST.split(':')
  connectStorageEmulator(connection.storage, storageHostname, Number(storagePort))

  return connection
}

export async function disposeTestFirebaseConnection(connection: FirebaseConnection): Promise<void> {
  await deleteApp(connection.app).catch(() => {})
}

/**
 * Signs a connection in as a given Google identity without a real OAuth
 * popup, using the Auth emulator's custom-token sign-in path. This is the
 * standard way to drive `onAuthStateChanged` with a real Firebase user in
 * emulator-backed tests.
 */
export async function signInEmulatedUser(
  connection: FirebaseConnection,
  input: { uid: string; email: string; displayName: string },
): Promise<void> {
  await adminAuth
    .createUser({ uid: input.uid, email: input.email, displayName: input.displayName })
    .catch(async (error: { code?: string }) => {
      if (error.code !== 'auth/uid-already-exists') throw error
    })

  const token = await adminAuth.createCustomToken(input.uid)
  await signInWithCustomToken(connection.auth, token)
}

export async function resetEmulators(): Promise<void> {
  await Promise.all([
    fetch(
      `http://${FIRESTORE_HOST}/emulator/v1/projects/${EMULATOR_PROJECT_ID}/databases/(default)/documents`,
      { method: 'DELETE' },
    ),
    fetch(`http://${AUTH_HOST}/emulator/v1/projects/${EMULATOR_PROJECT_ID}/accounts`, { method: 'DELETE' }),
    // Wipe every object in the shared emulator project's default bucket so one
    // test file's uploads can't leak into another. Same rationale as the
    // Firestore/Auth resets above. The admin Storage SDK picks up the emulator
    // host from FIREBASE_STORAGE_EMULATOR_HOST automatically.
    adminStorage.bucket().deleteFiles({ force: true }).catch(() => {}),
  ])
}
