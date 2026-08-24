import type { FirebaseStorage } from 'firebase/storage'
import type { FirebaseConnection } from './firebase'

/**
 * The single place in the new codebase that touches Firebase Storage.
 * Mirrors ticket 04's Firestore-seam rule: no screen or component imports
 * `firebase/storage` directly — only this module and `app/lib/firebase.ts`
 * (for the one-time `getStorage()` init) do. Two downstream consumers:
 * package images (ticket 15) and profile photos (ticket 21).
 *
 * Path/sanitization rules are ported 1:1 from legacy `API.uploadPkgImg`
 * (`public/index.html:2945-2958`) and `API.uploadProfilePhoto`
 * (`public/index.html:2959-2971`): `pakej/{id}_{ts}_{sanitized}` and
 * `profiles/{safe}_{ts}_{sanitized}`.
 *
 * Implementation note: this module talks to the Firebase Storage REST API
 * directly via `fetch` rather than using the JS SDK's `uploadBytes`/
 * `getDownloadURL`/`deleteObject` wrappers. The REST API is the same
 * endpoint the SDK wraps internally — `https://firebasestorage.googleapis.com`
 * in production, `http://{host}:{port}` in emulator mode — but the SDK's
 * XHR/gRPC transport doesn't work correctly against the storage emulator in
 * a Node/jsdom test environment (known issue: firebase/firebase-js-sdk#6621,
 * firebase/firebase-tools#4927), while `fetch` against the REST API does.
 * Using `fetch` here keeps the test seam real (no mocking) and the production
 * path standard (same REST API, same auth via `Authorization: Firebase`).
 */

interface StorageConfig {
  baseUrl: string
  bucket: string
  isEmulator: boolean
}

function getStorageConfig(storage: FirebaseStorage): StorageConfig {
  const s = storage as unknown as {
    _host?: string
    _protocol?: string
    _isUsingEmulator?: boolean
    _bucket?: { bucket?: string }
  }
  if (s._isUsingEmulator && s._host) {
    return {
      baseUrl: `${s._protocol ?? 'http'}://${s._host}`,
      bucket: s._bucket?.bucket ?? '',
      isEmulator: true,
    }
  }
  return {
    baseUrl: 'https://firebasestorage.googleapis.com',
    bucket: s._bucket?.bucket ?? '',
    isEmulator: false,
  }
}

function sanitizeFileName(name: string): string {
  return name.replace(/[^\w.\-]/g, '_')
}

function safeEmailKey(email: string): string {
  return String(email || 'user').replace(/[^a-z0-9@._-]/gi, '_')
}

async function getAuthToken(conn: FirebaseConnection | undefined, isEmulator: boolean): Promise<string | null> {
  if (isEmulator || !conn) return null
  const user = conn.auth.currentUser
  if (!user) return null
  try {
    return await user.getIdToken()
  } catch {
    return null
  }
}

async function uploadToStorage(
  conn: FirebaseConnection,
  path: string,
  file: Blob,
  contentType: string,
): Promise<string> {
  const { baseUrl, bucket, isEmulator } = getStorageConfig(conn.storage)
  const encodedPath = encodeURIComponent(path)
  const url = `${baseUrl}/v0/b/${bucket}/o?name=${encodedPath}`

  // Node's `fetch` doesn't serialize a `Blob` body the way a browser does
  // (it sends `[object Blob]` as the body string). Convert to `ArrayBuffer`
  // first so the actual bytes are uploaded in both Node and browser envs.
  const buffer = await file.arrayBuffer()

  const headers: Record<string, string> = {
    'Content-Type': contentType || 'application/octet-stream',
  }
  const token = await getAuthToken(conn, isEmulator)
  if (token) headers['Authorization'] = `Firebase ${token}`

  const res = await fetch(url, { method: 'POST', body: buffer, headers })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`Storage upload failed: ${res.status} ${text}`)
  }
  const body = (await res.json()) as { downloadTokens?: string }
  const downloadToken = (body.downloadTokens ?? '').split(',')[0] ?? ''
  return `${baseUrl}/v0/b/${bucket}/o/${encodedPath}?alt=media&token=${downloadToken}`
}

async function deleteFromStorage(
  conn: FirebaseConnection,
  imageUrl: string,
): Promise<void> {
  if (!imageUrl) return
  const { baseUrl, bucket, isEmulator } = getStorageConfig(conn.storage)

  // The download URL is `{base}/v0/b/{bucket}/o/{encodedPath}?alt=media&token=...`
  // For DELETE, strip the query string and hit the same object path. Use
  // URL parsing rather than string splitting so a path containing `/o/`
  // as a literal doesn't break the extraction.
  const url = new URL(imageUrl)
  // The pathname is `/v0/b/{bucket}/o/{encodedPath}` — take everything
  // after the `/o/` segment.
  const oIndex = url.pathname.indexOf('/o/')
  if (oIndex < 0) return
  const objectPath = url.pathname.slice(oIndex + 3)
  if (!objectPath) return
  const deleteUrl = `${baseUrl}/v0/b/${bucket}/o/${objectPath}`

  const headers: Record<string, string> = {}
  const token = await getAuthToken(conn, isEmulator)
  if (token) headers['Authorization'] = `Firebase ${token}`

  const res = await fetch(deleteUrl, { method: 'DELETE', headers })
  if (!res.ok && res.status !== 404) {
    const text = await res.text().catch(() => '')
    throw new Error(`Storage delete failed: ${res.status} ${text}`)
  }
}

/**
 * Uploads a package image to `pakej/{id}_{ts}_{sanitized}` and returns the
 * download URL — the URL the caller then writes back to
 * `juara_packages/{id}.img` via `updatePackage` (the caller's job, not this
 * module's, so this module stays Firestore-free). Ported from legacy
 * `API.uploadPkgImg` (`public/index.html:2945-2958`).
 */
export async function uploadPackageImage(
  conn: FirebaseConnection,
  packageId: string,
  file: Blob,
  fileName = 'image',
): Promise<string> {
  const path = `pakej/${packageId}_${Date.now()}_${sanitizeFileName(fileName)}`
  return uploadToStorage(conn, path, file, (file as Blob).type || 'image/png')
}

/**
 * Uploads a profile photo to `profiles/{safe}_{ts}_{sanitized}` and returns
 * the download URL — ported from legacy `API.uploadProfilePhoto`
 * (`public/index.html:2959-2971`). The caller writes the URL back to
 * `juara_users/{email}.photoURL` via the db seam.
 */
export async function uploadProfilePhoto(
  conn: FirebaseConnection,
  email: string,
  file: Blob,
  fileName = 'photo',
): Promise<string> {
  const path = `profiles/${safeEmailKey(email)}_${Date.now()}_${sanitizeFileName(fileName)}`
  return uploadToStorage(conn, path, file, (file as Blob).type || 'image/jpeg')
}

/**
 * Deletes the Storage object at the given download URL. A deliberate
 * deviation from legacy `slotBuang` (`public/index.html:3676-3678`), which
 * set the Firestore `img` field to `''` and orphaned the Storage object.
 * A falsy URL is a no-op — nothing to delete, resolve without hitting the API.
 */
export async function removePackageImage(conn: FirebaseConnection, imageUrl: string): Promise<void> {
  await deleteFromStorage(conn, imageUrl)
}

/** Same shape as `removePackageImage` for the profile-photo use case (ticket 21). */
export async function removeProfilePhoto(conn: FirebaseConnection, photoUrl: string): Promise<void> {
  await deleteFromStorage(conn, photoUrl)
}
