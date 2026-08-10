import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User as FirebaseUser,
} from 'firebase/auth'
import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore'
import type { FirebaseConnection } from '../firebase'
import { isRole, type Role } from '../domain/roles'
import { BOOTSTRAP_ADMIN_EMAIL, USERS_COLLECTION } from './constants'

export interface AppUser {
  email: string
  name: string
  role: Role
  uid: string
  cawangan: string
  photoURL: string
}

export interface PendingAccessRequest {
  email: string
  uid: string
  displayName: string
}

export interface GateMessage {
  tone: 'info' | 'warn' | 'error'
  title: string
  message: string
}

export type AuthStatus = AuthState['status']

type AuthState =
  | { status: 'loading'; user: null; pendingRequest: null; gateMessage: null }
  | { status: 'signed-out'; user: null; pendingRequest: null; gateMessage: GateMessage | null }
  | { status: 'unregistered'; user: null; pendingRequest: PendingAccessRequest; gateMessage: null }
  | { status: 'authenticated'; user: AppUser; pendingRequest: null; gateMessage: null }

export type AuthContextValue = AuthState & {
  signInWithGoogle: () => Promise<void>
  signOut: () => Promise<void>
  submitAccessRequest: (input: { name: string; phone: string }) => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

const INITIAL_STATE: AuthState = {
  status: 'loading',
  user: null,
  pendingRequest: null,
  gateMessage: null,
}

type AccountStatus = 'active' | 'pending' | 'inactive'

interface UserDocRecord {
  email: string
  name?: string
  role?: unknown
  status?: AccountStatus
  cawangan?: string
  photoURL?: string
}

function isPopupClosedError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'auth/popup-closed-by-user'
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Ralat tidak diketahui.'
}

async function rejectSignIn(
  firebase: FirebaseConnection,
  setState: (next: AuthState) => void,
  message: GateMessage,
): Promise<void> {
  setState({ status: 'signed-out', user: null, pendingRequest: null, gateMessage: message })
  await firebaseSignOut(firebase.auth).catch(() => {})
}

async function loadOrProvisionUser(firebase: FirebaseConnection, fbUser: FirebaseUser) {
  const email = (fbUser.email ?? '').trim().toLowerCase()
  const userRef = doc(firebase.db, USERS_COLLECTION, email)
  let snap = await getDoc(userRef)

  if (!snap.exists() && email === BOOTSTRAP_ADMIN_EMAIL) {
    await setDoc(userRef, {
      email,
      name: fbUser.displayName || 'Admin',
      role: 'superadmin',
      status: 'active',
      uid: fbUser.uid,
      createdAt: new Date().toISOString(),
      bootstrap: true,
    })
    snap = await getDoc(userRef)
  } else if (snap.exists() && email === BOOTSTRAP_ADMIN_EMAIL && (snap.data() as UserDocRecord)?.role !== 'superadmin') {
    await updateDoc(userRef, { role: 'superadmin' }).catch(() => {})
    snap = await getDoc(userRef)
  }

  return { email, userRef, snap }
}

export function AuthProvider({
  firebase,
  children,
}: {
  firebase: FirebaseConnection
  children: ReactNode
}) {
  const [state, setState] = useState<AuthState>(INITIAL_STATE)

  useEffect(() => {
    setState(INITIAL_STATE)

    const unsubscribe = onAuthStateChanged(firebase.auth, async (fbUser) => {
      if (!fbUser) {
        setState((prev) => ({ status: 'signed-out', user: null, pendingRequest: null, gateMessage: prev.gateMessage }))
        return
      }

      try {
        const { email, userRef, snap } = await loadOrProvisionUser(firebase, fbUser)

        if (!snap.exists()) {
          setState({
            status: 'unregistered',
            user: null,
            gateMessage: null,
            pendingRequest: { email, uid: fbUser.uid, displayName: fbUser.displayName || email },
          })
          return
        }

        const data = snap.data() as UserDocRecord

        if (data.status === 'pending') {
          await rejectSignIn(firebase, setState, {
            tone: 'warn',
            title: 'Menunggu kelulusan',
            message: 'Permintaan akses anda sedang menunggu kelulusan admin.',
          })
          return
        }

        if (data.status === 'inactive') {
          await rejectSignIn(firebase, setState, {
            tone: 'error',
            title: 'Akses dinyahaktifkan',
            message: 'Akaun anda telah dinyahaktifkan oleh admin.',
          })
          return
        }

        await updateDoc(userRef, { uid: fbUser.uid, lastLogin: new Date().toISOString() }).catch(() => {})

        setState({
          status: 'authenticated',
          pendingRequest: null,
          gateMessage: null,
          user: {
            email,
            name: data.name || email,
            role: isRole(data.role) ? data.role : 'agent',
            uid: fbUser.uid,
            cawangan: data.cawangan ?? '',
            photoURL: data.photoURL || fbUser.photoURL || '',
          },
        })
      } catch (error) {
        await rejectSignIn(firebase, setState, {
          tone: 'error',
          title: 'Ralat',
          message: 'Gagal sahkan akses: ' + errorMessage(error),
        })
      }
    })

    return unsubscribe
  }, [firebase])

  const signInWithGoogle = useCallback(async () => {
    setState((prev) => ({ ...prev, gateMessage: null }))
    try {
      await signInWithPopup(firebase.auth, firebase.googleProvider)
    } catch (error) {
      if (isPopupClosedError(error)) return
      setState({
        status: 'signed-out',
        user: null,
        pendingRequest: null,
        gateMessage: { tone: 'error', title: 'Gagal log masuk', message: errorMessage(error) },
      })
    }
  }, [firebase])

  const signOut = useCallback(async () => {
    await firebaseSignOut(firebase.auth)
  }, [firebase])

  const submitAccessRequest = useCallback(
    async ({ name, phone }: { name: string; phone: string }) => {
      const pending = state.pendingRequest
      if (!pending) throw new Error('No pending sign-in to attach a request to.')

      // No `cawangan` (branch) field yet: the branch lookup this legacy form
      // requires doesn't exist until ticket 03 (domain constants). Ticket 18's
      // approval screen will see these pending docs without a branch set.
      await setDoc(doc(firebase.db, USERS_COLLECTION, pending.email), {
        email: pending.email,
        uid: pending.uid,
        name,
        phone,
        role: 'agent',
        status: 'pending',
        createdAt: new Date().toISOString(),
      })

      await rejectSignIn(firebase, setState, {
        tone: 'info',
        title: 'Permintaan dihantar',
        message: 'Sila tunggu kelulusan admin sebelum log masuk semula.',
      })
    },
    [firebase, state.pendingRequest],
  )

  const value: AuthContextValue = { ...state, signInWithGoogle, signOut, submitAccessRequest }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider')
  return ctx
}
