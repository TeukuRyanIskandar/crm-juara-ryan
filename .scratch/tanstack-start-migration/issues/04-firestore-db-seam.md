# 04 — Firestore db/ seam: typed modules per collection

**What to build:** One single place in the codebase that every future screen goes through for reading or writing `juara_leads`, `juara_users`, `juara_campaigns`, `juara_packages`, and `juara_config` — no screen or component ever calls the Firestore SDK directly. Each module's read/write shape matches the existing collection's field names exactly (no schema changes).

**Blocked by:** 02

**Status:** ready-for-agent

- [x] A typed module exists for each of the five collections, covering every read/write operation the current app performs against it.
- [x] Writing through the new module and reading the result back with the old app's Firestore listeners shows no shape drift.
- [x] No other part of the new codebase imports the Firestore SDK directly (only these five modules do).
- [x] The legacy `juara_agents` collection and `juara_config/assignments` document are reachable through this seam as-is (not restructured).

## Comments

**Implementation notes (2026-08-10):** Five modules under `app/lib/db/`, one per collection, surveyed directly from `public/index.html`'s centralized `API` object (`public/index.html:2883-2958`), the auth bootstrap flow (`public/index.html:2806-2845`), and the user-rename batch (`public/index.html:4127-4147`) — that survey turned up every Firestore call the legacy app makes, so each function below maps 1:1 to a legacy operation rather than being newly designed:

- `leads.ts` — `subscribeToLeads`, `addLead`, `updateLead` (also how the recycle bin restores a lead, via `{ deleted: false }`), `deleteLead`.
- `packages.ts` — `subscribeToPackages`, `addPackage`, `updatePackage` (also used after a Storage image upload completes), `deletePackage`.
- `campaigns.ts` — `subscribeToCampaigns`, `addCampaign`, `updateCampaign`, `deleteCampaign`, plus a read-only `subscribeToCampaignHistory` for `juara_campaign_history` (the legacy app only ever reads that collection).
- `config.ts` — `subscribeToTargets`/`saveTargets` and `subscribeToStateAssignments`/`saveStateAssignments` for the `juara_config/targets` and `juara_config/state_assignments` docs, plus a read-only `subscribeToPackageAssignments` for `juara_config/assignments` (legacy, read-only in the current app too — the Apps Script snippet generator is the only reader).
- `users.ts` — `getUser`, `createUser` (bootstrap self-provision, request-access), `updateUser` (role re-promotion, `lastLogin` stamping), `saveUser` (merge-set from the admin user-management screen), `migrateUserEmail` (the rename batch: set-with-merge on the new email id + delete the old one), `subscribeToUsers`, plus a read-only `subscribeToLegacyAgents` for `juara_agents` (superseded by `juara_users`, never migrated, explicitly out of scope to restructure per spec.md).

Every module returns/accepts raw `{ ...docData, _id }` shapes with no field renaming or defaulting — the seam is deliberately dumb about domain meaning (e.g. `config.ts`'s subscribes yield `null` when a doc doesn't exist rather than baking in the legacy app's default-target values; that default-merging is UI/domain logic for a later ticket to own).

`app/lib/auth/auth-context.tsx` was refactored to go through `db/users.ts` instead of calling `firebase/firestore` directly (it was the only other file doing so — `app/lib/firebase.ts`'s `getFirestore()` call remains the sole SDK-init exception). `USERS_COLLECTION` moved from `app/lib/auth/constants.ts` into `db/users.ts`; `tests/auth-gate.test.tsx` updated its import accordingly.

Testing: one test file per module (`tests/db-*.test.ts`) against the Firebase Emulator Suite, each writing through the new module and reading back with the Firestore Admin SDK (and vice versa) to check for shape drift — no mocking, matching the spec's one-test-seam decision. Doing this surfaced a real test-infra bug: with 5 new Firestore-backed test files, Vitest's default cross-file parallelism let one file's `resetEmulators()` wipe another file's in-flight writes, since all test files share one emulator project. Fixed by setting `fileParallelism: false` in `vitest.config.ts` — necessary now that more than one Firestore-touching test file exists side by side with `auth-gate.test.tsx`.

`/code-review` caught a real bug in the initial port of `migrateUserEmail`: the legacy app's `oldEmail === newEmail` early-return (`public/index.html:4130`) hadn't been carried over, so calling it with an unchanged email would `batch.set` and `batch.delete` the *same* document key in one batch — Firestore resolves same-key batch mutations in commit order, so the delete would win and silently erase the user's document. Fixed by restoring the guard (falls back to `saveUser`) and added a regression test.
