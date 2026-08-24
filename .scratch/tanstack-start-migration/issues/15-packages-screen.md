# 15 — Packages screen (CRUD)

**What to build:** A manager or superadmin can create, view, edit, and remove packages that feed the pricing calculation. A manager can also upload and remove a package image through the Storage seam (ticket 27), matching the legacy "Katalog Pakej" screen.

**Blocked by:** 04, 27

**Status:** ready-for-agent

- [x] Package CRUD operations persist through the db seam (04) with no schema changes to `juara_packages`.
- [x] A package edited here is reflected the next time the pricing module (05) is used in the lead form.
- [x] A manager can upload/remove a package image through the Storage seam (27); the `img` field on `juara_packages` is updated and the card re-renders.
- [x] An agent sees no add/edit/delete/upload controls.

## Comments

**Implementation notes (2026-08-24):** One new route, one sidebar link, one new test file.

- `app/routes/_authenticated/packages.tsx` — the full Katalog Pakej screen as the `/_authenticated/packages` route. Modeled on `campaigns.tsx`'s structure: live list via `useCollection(firebase.db, subscribeToPackages)`, writes via `addPackage`/`updatePackage`/`deletePackage` (db seam 04, no schema changes — `name`,`price`,`cat`,`desc`,`bilik.{b2,b3,b4}`). Category chips (Umrah/Haji/Pelancongan, matching `public/index.html:1307`) + search input. Card grid reusing `km-grid`/`km-card` classes; each card shows per-pax room rates via `roomRate` (`domain/pricing.ts`) so display matches the lead-form calculation. Form modal (add/edit) + `ConfirmModal` for delete — same shapes as `campaigns.tsx`.
- `app/components/shell/AppShell.tsx` — added "Katalog Pakej" sidebar link → `/packages`.
- `tests/packages.test.tsx` — 9 emulator-backed tests.

**Role gating** (`roles.ts`): `isManager` (admin+superadmin) sees Tambah/Edit/upload; `isSuperadmin`-only sees Padam. Matches legacy `deletePkgAsk` superadmin guard (`public/index.html:3654`) and `isMgr()` for edit.

**Image upload** via ticket 27's Storage seam: `uploadPackageImage(firebase, id, file, fileName)` → `updatePackage(db, id, { img: url })`. Image slot supports both click-to-browse (`<input type=file>`) and drag-and-drop, ported from legacy `slotPilih`/`slotDrop`/`hantarGambar` (`public/index.html:3666-3684`). Image removal: `removePackageImage(firebase, pkg.img)` then `updatePackage(db, id, { img: '' })` — the screen orchestrates the two seams (Storage for the file, Firestore for the field). This differs from legacy `slotBuang` which only set `img:''` and orphaned the Storage object — ticket 27's `removePackageImage` actually deletes the underlying file.

**Pricing linkage (criterion 2):** The lead form already subscribes to `juara_packages` via `useLeadFormData` → `subscribeToPackages`, so an edit on the packages screen flows through automatically. The test `criterion 2: a package edited on the packages screen is reflected the next time the lead form uses it` proves this end-to-end: edit the price on `/packages`, navigate to `/leads/new`, select the package, assert the displayed value reflects the new price.

Tests: `tests/packages.test.tsx` — 9 route-level emulator tests: manager add persists via db seam; manager edit updates Firestore; agent sees no controls; superadmin delete via edit modal confirm; image upload via card slot persists to `img` field; image remove clears `img` and deletes Storage object; pricing linkage (edit price on `/packages` → reflected in `/leads/new`); category chip filtering; empty-name rejection guard.

`/code-review`: standards and spec axes run together (both tickets in one session). See the review output for details. One finding: the `PackageFormData` interface needed an index signature `[field: string]: unknown` to satisfy `PackageInput`'s `Record<string, unknown>` — fixed before the final test run. No other findings.

**Verification:** `npm run typecheck` clean; `npm test` green — 15 files, 98 tests (9 new packages tests + 7 new storage tests).
