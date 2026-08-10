# 02 — Scaffold: injectable Firebase connection, Google auth gate, role model, authenticated shell

**What to build:** A person can open the new app, sign in with their Google account exactly as they do today, and land inside an authenticated shell (sidebar, header, notification area placeholder) once recognized. The three-tier role model (superadmin/admin/agent) is established, along with today's exact login-gate behavior: the bootstrap-admin account self-provisions and is continuously re-promoted on every login, pending/inactive accounts are held out of the app, and an unrecognized Google account is routed to a request-access flow instead of the app shell. The Firestore/Auth connection is a value the app is given, not a module-level singleton, so it can be swapped for a test connection later.

**Blocked by:** None

**Status:** ready-for-agent

- [x] Signing in with a Google account recognized as an approved user lands inside the authenticated shell.
- [x] Signing in with the bootstrap-admin account grants/re-confirms superadmin on every login.
- [x] Signing in with a pending or inactive account does not reach the app shell.
- [x] Signing in with an unrecognized account reaches a request-access flow, not the app shell.
- [x] The Firestore/Auth connection is passed into the app rather than referenced as a global singleton.

## Comments

**Implementation notes (2026-08-10):** TanStack Start + React + TypeScript scaffolded from scratch under `app/`. The Firebase/Auth connection is created once via `createFirebaseConnection()` (`app/lib/firebase.ts`) and threaded through TanStack Router's `context` (`app/router.tsx`), not imported as a module singleton — `getRouter({ firebase, history })` lets tests inject a connection pointed at the Firebase Emulator Suite instead. The auth gate (`app/lib/auth/auth-context.tsx`) mirrors `public/index.html:2717-2880` exactly for the bootstrap-admin self-provision/re-promotion, pending/inactive rejection, and unregistered → request-access paths. Tests (`tests/auth-gate.test.tsx`) run against the real Auth + Firestore emulators (`npm test`, via `firebase emulators:exec`), matching the spec's one-test-seam decision — no mocking.

Two deliberate, scoped-down deviations from the legacy request-access form, both because branch/state lookups don't exist yet (that's ticket 03):
- The form collects name + phone only, no `cawangan` (branch) selector. Pending user docs written by this flow have no `cawangan` field until a later ticket adds the selector — ticket 18/19's approval screen should expect that gap on older pending requests.
- Phone validation is preserved (`normalizePhoneMY`, ≥10 digits after normalization, matching `public/index.html:1423`) but branch is obviously not required since it isn't collected.

Also: an invalid/missing `role` on a user doc now defaults to `agent` instead of trusting the stored value outright (legacy trusted it unguarded) — a minor defensive deviation from "exactly," flagged here rather than silently.
