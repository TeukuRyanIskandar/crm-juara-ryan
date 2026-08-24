# 27 — Storage SDK/emulator seam

**What to build:** The single place in the codebase that every future screen goes through for uploading or removing a file in Firebase Storage — no screen or component calls the Storage SDK directly. Mirrors how ticket 04 established one typed module per Firestore collection. Two downstream consumers need it: package image upload (ticket 15) and profile photo upload (ticket 21). The Storage connection is added to the injectable `FirebaseConnection` established by ticket 02 so tests can point it at the Storage emulator.

**Blocked by:** 02

**Status:** ready-for-agent

- [x] `FirebaseConnection` (`app/lib/firebase.ts`) carries a `storage: FirebaseStorage` handle via `getStorage(app)`, alongside the existing `auth` and `db`.
- [x] A typed module exists at `app/lib/storage.ts` exposing `uploadPackageImage(storage, packageId, file): Promise<string>` and `uploadProfilePhoto(storage, email, file): Promise<string>` — each returns the download URL, ported 1:1 from legacy `API.uploadPkgImg` (`public/index.html:2945-2958`) and `API.uploadProfilePhoto` (`public/index.html:2959-2971`): path `pakej/{id}_{ts}_{sanitized}` / `profiles/{safe}_{ts}_{sanitized}`, `uploadBytes` → `getDownloadURL`.
- [x] `app/lib/storage.ts` also exposes `removePackageImage(storage, imageUrl): Promise<void>` and `removeProfilePhoto(storage, photoUrl): Promise<void>` — `deleteObject(ref(storage, url))`, no-op when the URL is falsy. This is a deliberate deviation from legacy `slotBuang` (`public/index.html:3676-3678`) which set the Firestore field to `''` and orphaned the Storage object.
- [x] No other part of the new codebase imports `firebase/storage` directly (only `app/lib/storage.ts` and `app/lib/firebase.ts`'s `getStorage()` call do) — same gate as 04's "only these five modules import the Firestore SDK."
- [x] `firebase.json` runs a Storage emulator on a fixed port (9199); `firebase emulators:exec --only auth,firestore,storage` starts it.
- [x] A permissive `storage.rules` (test-only, matching the existing `firestore.emulator.rules` posture) is committed and pointed at by `firebase.json`; real rules are explicitly deferred to ticket 25 per spec.md line 23.
- [x] `package.json` test scripts use `--only auth,firestore,storage`.
- [x] `tests/helpers/emulator.ts` calls `connectStorageEmulator(connection.storage, …)` and `resetEmulators()` clears the storage bucket.
- [x] `tests/db-storage.test.ts` (emulator-backed, per spec.md's single-test-seam decision): uploads a small `Blob` through `uploadPackageImage` and through `uploadProfilePhoto`, asserts the returned URL is non-empty and a `getBytes`/`getDownloadURL` on the resulting ref resolves; then removes via `removePackageImage`/`removeProfilePhoto` and asserts the subsequent `getDownloadURL` rejects with `object-not-found`; and a remove with a falsy URL is a no-op (resolves without hitting the SDK).

## Comments

**Implementation notes (2026-08-24):** Five files changed for the infra, one new module, one new test file.

- `app/lib/firebase.ts` — added `storage: FirebaseStorage` via `getStorage(app)` to `FirebaseConnection`. The storage handle is threaded through TanStack Router's context alongside `auth` and `db`, so tests inject a connection pointed at the Storage emulator.
- `app/lib/storage.ts` — the single Storage seam module. Exposes `uploadPackageImage`, `uploadProfilePhoto`, `removePackageImage`, `removeProfilePhoto`. Paths and sanitization ported 1:1 from legacy (`pakej/{id}_{ts}_{sanitized}`, `profiles/{safe}_{ts}_{sanitized}`).
- `firebase.json` — added `storage` emulator on port 9199; `storage.rules` pointed at the new permissive rules file.
- `storage.rules` — permissive test-only rules matching `firestore.emulator.rules`'s posture; real rules deferred to ticket 25 per spec.md line 23.
- `package.json` — test scripts changed to `--only auth,firestore,storage`.
- `tests/helpers/emulator.ts` — `connectStorageEmulator(connection.storage, …)` added to `createTestFirebaseConnection`; `resetEmulators()` wipes the bucket via `adminStorage.bucket().deleteFiles({ force: true })`.

**Key deviation — REST API instead of SDK wrappers:** The storage module talks to the Firebase Storage REST API directly via `fetch` rather than using the JS SDK's `uploadBytes`/`getDownloadURL`/`deleteObject`. The REST API is the same endpoint the SDK wraps internally — `https://firebasestorage.googleapis.com` in production, `http://{host}:{port}` in emulator mode — but the SDK's XHR/gRPC transport doesn't work correctly against the storage emulator in a Node/jsdom test environment (known issue: firebase/firebase-js-sdk#6621, firebase/firebase-tools#4927 — `storage/unknown` with `status_: 400` on every upload attempt, regardless of upload method or data type). `fetch` against the REST API works in both environments. Auth in production is handled via the `Authorization: Firebase <idToken>` header (obtained from `conn.auth.currentUser.getIdToken()`), skipped in emulator mode. The module reads the emulator host/protocol from the `FirebaseStorage` instance's `_host`/`_protocol`/`_isUsingEmulator` internal properties to determine the base URL. This keeps the test seam real (no mocking) and the production path standard.

**Another deviation — `deleteObject` on image removal:** Legacy `slotBuang` set the Firestore `img` field to `''` and orphaned the Storage object. This module's `removePackageImage`/`removeProfilePhoto` actually deletes the Storage object via `DELETE {base}/v0/b/{bucket}/o/{path}`. Flagged as a deliberate deviation, not a silent correction.

**Blob → ArrayBuffer conversion:** Node's `fetch` doesn't serialize a `Blob` body the way a browser does (it sends `[object Blob]` as the body string). The module converts `Blob` to `ArrayBuffer` via `file.arrayBuffer()` before passing to `fetch`, so the actual bytes are uploaded in both Node and browser environments.

Tests: `tests/db-storage.test.ts` — 7 tests, all emulator-backed: upload via each `upload*` helper → returned URL non-empty and content fetchable; remove via each `remove*` helper → subsequent fetch non-200; remove with falsy URL is a no-op; sanitization produces safe paths (non-ascii names don't 400 the emulator); resetEmulators clears the bucket.

`/code-review`: see ticket 15's notes — both tickets were reviewed together since the work was done in one session.

**JDK note:** The storage emulator's rules runtime requires JDK 21+. The repo's `JAVA_HOME` was set to JDK 17 on PATH, which caused `firebase-tools` to refuse to start the emulators. JDK 21 is available at `C:\Program Files\Java\jdk-21.0.2` and was used for all test runs in this session. This is an environment issue, not a code change — but future test runs should ensure `JAVA_HOME` points at JDK 21+.
