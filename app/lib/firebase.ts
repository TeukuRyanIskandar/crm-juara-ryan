import { initializeApp, type FirebaseApp } from 'firebase/app'
import { getAuth, GoogleAuthProvider, type Auth } from 'firebase/auth'
import { getFirestore, type Firestore } from 'firebase/firestore'
import { getStorage, type FirebaseStorage } from 'firebase/storage'

export interface FirebaseConfig {
  apiKey: string
  authDomain: string
  projectId: string
  storageBucket: string
  messagingSenderId: string
  appId: string
}

export interface FirebaseConnection {
  app: FirebaseApp
  auth: Auth
  db: Firestore
  storage: FirebaseStorage
  googleProvider: GoogleAuthProvider
}

export function createFirebaseConnection(config: FirebaseConfig, appName?: string): FirebaseConnection {
  const app = initializeApp(config, appName)
  return {
    app,
    auth: getAuth(app),
    db: getFirestore(app),
    storage: getStorage(app),
    googleProvider: new GoogleAuthProvider(),
  }
}
