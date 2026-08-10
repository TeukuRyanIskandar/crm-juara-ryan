import type { FirebaseConfig } from './firebase'

// Same project the legacy public/index.html connects to. Firebase web config
// values are not secrets (they're already shipped to every browser); the
// values that matter are enforced by Firestore/Auth rules, not by hiding this.
export const firebaseConfig: FirebaseConfig = {
  apiKey: 'AIzaSyDoeFDNz1bEFr1uAmPz4gtu8c71LvJDcok',
  authDomain: 'akmal-crm-2026-c8a29.firebaseapp.com',
  projectId: 'akmal-crm-2026-c8a29',
  storageBucket: 'akmal-crm-2026-c8a29.firebasestorage.app',
  messagingSenderId: '403408115667',
  appId: '1:403408115667:web:0630b672299bc03a304126',
}
