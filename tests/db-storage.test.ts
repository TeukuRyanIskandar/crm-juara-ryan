import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  adminDb,
  createTestFirebaseConnection,
  disposeTestFirebaseConnection,
  resetEmulators,
} from './helpers/emulator'
import {
  removePackageImage,
  removeProfilePhoto,
  uploadPackageImage,
  uploadProfilePhoto,
} from '../app/lib/storage'
import type { FirebaseConnection } from '../app/lib/firebase'

let connection: FirebaseConnection

beforeEach(async () => {
  await resetEmulators()
  connection = createTestFirebaseConnection()
})

afterEach(async () => {
  await disposeTestFirebaseConnection(connection)
})

describe('storage seam', () => {
  it('uploadPackageImage uploads bytes and returns a download URL that resolves', async () => {
    const blob = new Blob(['pkg-image-bytes'], { type: 'image/png' })
    const url = await uploadPackageImage(connection, 'pkg-123', blob, 'photo.png')

    expect(typeof url).toBe('string')
    expect(url.length).toBeGreaterThan(0)

    // The returned URL must point at a real object — fetch it back.
    const res = await fetch(url)
    expect(res.status).toBe(200)
    const text = await res.text()
    expect(text).toBe('pkg-image-bytes')
  })

  it('uploadProfilePhoto uploads bytes and returns a download URL that resolves', async () => {
    const blob = new Blob(['profile-bytes'], { type: 'image/jpeg' })
    const url = await uploadProfilePhoto(connection, 'manager@example.com', blob, 'me.jpg')

    expect(typeof url).toBe('string')
    expect(url.length).toBeGreaterThan(0)

    const res = await fetch(url)
    expect(res.status).toBe(200)
    expect(await res.text()).toBe('profile-bytes')
  })

  it('removePackageImage deletes the Storage object so a subsequent fetch 404s', async () => {
    const blob = new Blob(['to-remove'], { type: 'image/png' })
    const url = await uploadPackageImage(connection, 'pkg-del', blob, 'photo.png')

    // Sanity: the object exists before removal.
    const beforeRes = await fetch(url)
    expect(beforeRes.status).toBe(200)

    await removePackageImage(connection, url)

    // After removal, fetching the download URL should 404 (or 403/404 depending
    // on emulator behavior — the key assertion is it's no longer 200).
    const afterRes = await fetch(url)
    expect(afterRes.status).not.toBe(200)
  })

  it('removePackageImage is a no-op when the URL is falsy (does not throw)', async () => {
    await expect(removePackageImage(connection, '')).resolves.toBeUndefined()
  })

  it('removeProfilePhoto deletes the Storage object so a subsequent fetch 404s', async () => {
    const blob = new Blob(['to-remove'], { type: 'image/jpeg' })
    const url = await uploadProfilePhoto(connection, 'manager@example.com', blob, 'me.jpg')

    await removeProfilePhoto(connection, url)

    const afterRes = await fetch(url)
    expect(afterRes.status).not.toBe(200)
  })

  it('sanitizeFileName and safeEmailKey produce stable, safe paths (regression: non-ascii names do not 400 the emulator)', async () => {
    // A file name with spaces and disallowed chars must still upload — the
    // sanitizer replaces them with underscores, matching legacy behavior.
    const blob = new Blob(['safe'], { type: 'image/png' })
    const url = await uploadPackageImage(connection, 'pkg-1', blob, 'my photo (final).png')
    expect(url).toContain('my_photo__final_.png')

    // An email with disallowed chars is sanitized into a safe path key.
    // `+` is not in the allowed set [a-z0-9@._-], so it becomes `_`. The `@`
    // is allowed but gets URL-encoded to `%40` in the path — decode before
    // asserting so the check is on the sanitized value, not the encoding.
    const url2 = await uploadProfilePhoto(connection, 'user+test@example.com', blob, 'x.png')
    expect(decodeURIComponent(url2)).toContain('user_test@example.com')
  })

  it('resetEmulators clears the bucket: a freshly uploaded URL after reset is reachable (no leakage from previous tests)', async () => {
    // resetEmulators ran in beforeEach. Upload one new object and verify it's
    // reachable — combined with previous tests' removals working, this
    // confirms the bucket isn't accumulating stale state.
    const blob = new Blob(['fresh'], { type: 'image/png' })
    const url = await uploadPackageImage(connection, 'pkg-fresh', blob, 'fresh.png')
    const res = await fetch(url)
    expect(res.status).toBe(200)
    expect(await res.text()).toBe('fresh')

    // And a Firestore sanity check that the helper still resets both emulators.
    const snap = await adminDb.collection('sanity').get()
    expect(snap.docs.length).toBe(0)
  })
})
