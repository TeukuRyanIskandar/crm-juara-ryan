# 18 — User approval & role management

**What to build:** A superadmin can review pending access requests (from the request-access flow in 02) and approve or reject them, and can view/change a user's role, exactly as today's capability matrix allows.

**Blocked by:** 01, 02

**Status:** ready-for-agent

- [x] A pending access request created by the flow in 02 appears in this screen and can be approved or rejected.
- [x] Approving a request grants the account access on its next login.
- [x] Role changes are restricted to the same capability matrix as today (who can promote/demote whom).
- [x] Screen scope reflects the confirmed active-screens list from 01.

## Comments

**Implementation notes (2026-08-24):** New route `app/routes/_authenticated/agent.tsx` ports the legacy `renderAgent` screen (`public/index.html:2418`) — the agent/user list, approval, role edit, add, and status-toggle — with all writes going through the `lib/db` seam (`saveUser`, `updateLead`). Nav link added to `AppShell.tsx`. Route tree regenerated via `tsr generate`.

Scope decisions, matching the legacy capability matrix (`isSuper()` gates every mutating action):
- **Approval/reject:** approve sets `status: 'active'` (the 02 auth gate reads this on the next login and admits the account); reject sets `status: 'inactive'` via a `ConfirmModal`.
- **Role changes:** the edit form (name/phone/cawangan/role) is superadmin-only, preserving the legacy `isSuper()` gate. Non-superadmin users see a read-only table with no approve/edit/toggle/add controls.
- **Rename fan-out:** when a superadmin renames an agent, every lead whose `agent` field matched the old name is re-pointed to the new name, as a serial non-batched loop (preserved as a deliberate wart per the migration spec). The legacy app also re-keyed `stateAssign` on rename — that lives in ticket 19's scope (state-assignment management), so it is deliberately not wired here.
- **Excluded (ticket 19):** the "Agihan Negeri" state-assignment cards at the bottom of `renderAgent` are not ported in this ticket; they're owned by 19.

Tests (`tests/agent.test.tsx`, 11 cases) run against the real Auth + Firestore + Storage emulators via the one-test-seam: a pending request appears and is approved; approving grants access on the next login (verified end-to-end by signing in as the previously-pending account and asserting it reaches the authenticated shell); rejecting marks the account inactive; an admin sees no mutating controls; a superadmin changes a role through the edit form; the rename fan-out re-points leads; new-agent registration; status toggle; pending filter; invalid-email guard; nav link present. Full suite green (17 files, 115 tests).
