# 21 — Profile self-edit

**What to build:** Any signed-in user can edit their own phone number, branch, and profile photo.

**Blocked by:** 02

**Status:** ready-for-agent

- [x] A user can update their phone, branch, and photo, and the change persists and is reflected elsewhere in the app (e.g. team/leaderboard displays) that shows those fields.
- [x] A user cannot edit another user's profile fields from this screen.

## Comments

**Implementation notes (2026-08-26):**

1. **What was built** —
   - `app/routes/_authenticated/profile.tsx` — the self-edit profile screen. Ports legacy `renderProfil` (`public/index.html:2583-2646`): photo wrap + name/role pill, an editable phone+cawangan form (`simpanProfil` at `public/index.html:3860-3868`), a "Ringkasan Saya" monthly stats panel (legacy `agenStatBulan`), and an "Akaun & Sesi" panel. Photo upload ports `hantarFotoProfil` (`public/index.html:3850-3854`) and removal ports `buangFotoProfil` (`public/index.html:3856-3858`).
   - `app/components/shell/AppShell.tsx` — added a "Profil Saya" nav link (legacy had a profile entry in the `Akaun` nav group at `public/index.html:1106` and a user-chip shortcut at `public/index.html:1116`).
   - `app/routeTree.gen.ts` — regenerated via `tsr generate` (matches the established convention: no `@tanstack/react-start` `Register` augmentation, consistent with prior tickets' committed state; the file is `// @ts-nocheck` so it typechecks clean either way).
   - Reuses the existing `saveUser`/`subscribeToUsers` db-seam functions (`app/lib/db/users.ts`) and the `uploadProfilePhoto`/`removeProfilePhoto` storage-seam functions (`app/lib/storage.ts`, ticket 27) — no new db/storage functions needed.

2. **Decisions worth flagging** —
   - **Self-only is enforced structurally, not by a runtime check.** The screen's email key comes from `auth.user.email` — there is no URL param, no selectable user list, and no input that could redirect a save to another user's document. This satisfies criterion 2 by construction. (A real server-side guard is out of scope per spec.md's security exclusion.)
   - **Photo removal deviates from legacy on purpose.** Legacy `buangFotoProfil` (`public/index.html:3857`) only cleared `photoURL` and orphaned the Storage object. The new app clears `photoURL` first (the user-visible state, not gated on Storage timing), then best-effort deletes the Storage object via `removeProfilePhoto` (ticket 27 built it for this). This mirrors how the packages screen (ticket 15) treats image removal and is not in spec.md's "Deliberately preserved warts" list (that list covers only the serial non-batched write loops, the unbounded activity log, and the in-memory notification list). The Firestore clear ordering (field first, storage delete second) was forced by a full-suite test flake where the storage emulator's DELETE timing gated the field clear under parallel test-file contention.
   - **Mid-edit input re-seeding is suppressed.** Legacy read input values fresh from the DOM on save, so a subscription update mid-edit never clobbered typed text. A React controlled input would — so the re-seed `useEffect` skips while `editing` is true, preserving in-progress edits when a snapshot (e.g. the auth context's own `lastLogin` write-back) arrives during editing.
   - **Role is intentionally not editable here** — superadmin manages roles via the agent screen (ticket 18), matching legacy which never exposed role on the self-edit form.
   - **Scoped out:** the legacy profile screen's in-card "Log keluar" link is not ported — the `AppShell` header already renders a "Log out" button for every authenticated route, so it would be redundant. No ticket inherits this; it's a deliberate dedupe.

3. **Tests** — `tests/profile-self-edit.test.tsx`, 4 tests:
   - `a user updates their own phone, branch, and photo, and the change persists and surfaces on the team leaderboard` — end-to-end: uploads a photo via the storage seam, edits phone+cawangan, saves, asserts Firestore persistence (phone normalized to `60...` form, cawangan updated, photoURL is a non-empty URL), then navigates to `/team` and asserts the agent card shows the new branch and an `<img class="av-img">` (covers criterion 1).
   - `a user cannot edit another user profile fields from this screen — writes land only on the signed-in user document` — Agent A edits; Agent B's doc is asserted unchanged afterward; the screen never renders Agent B's data (covers criterion 2).
   - `a phone shorter than 10 digits blocks the save and writes nothing` — validation parity with legacy `simpanProfil` (`public/index.html:3863`); asserts no Firestore write and the alert surfaces.
   - `removing the profile photo clears photoURL on the user document` — seeds a `photoURL`, clicks remove, asserts the field clears and the `<img>` unmounts. (The storage-DELETE path itself is covered by the packages test suite; this test avoids the storage-upload race that flaked under full-suite parallel contention.)

4. **`/code-review`** — quick effort, both axes (Standards + Spec), self-review against the diff. **Standards:** one judgement-call smell — `ROLE_PILL`/`MON`/`initial`/`relTime`/`AV` are re-declared in this route, duplicating `app/routes/_authenticated/agent.tsx` and `team.tsx`. This is consistent with the existing repo convention (each route re-declares these small helpers; no shared `app/lib/domain/format` or `ui` module exists yet), so it's left as-is — a future extraction ticket could gather them. No hard standard violations. **Spec:** no findings — both acceptance criteria are covered by tests, role is correctly non-editable, the db/storage seams are used exclusively, and legacy line references are preserved. Resolved: nothing to resolve.
