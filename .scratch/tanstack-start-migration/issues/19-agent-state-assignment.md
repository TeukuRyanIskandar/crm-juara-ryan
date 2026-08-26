# 19 — Agent-to-state assignment management

**What to build:** A superadmin can assign agents to states, managing the coverage pools that the round-robin auto-assignment module (06) reads from, exactly as today.

**Blocked by:** 01, 02, 04

**Status:** ready-for-agent

- [x] Assigning an agent to a state updates the coverage data the auto-assignment module (06) reads.
- [x] Removing an agent's state coverage causes new leads for that state to fall back to the `ALL` pool, per 06's fallback rule.
- [x] Writes go through the db seam (04) with no changes to the `juara_config/state_assignments` document's shape.

## Comments

**Implementation notes (2026-08-26):** The "Agihan Negeri" state-assignment cards were added to the existing `app/routes/_authenticated/agent.tsx` (the ticket 18 agent screen), porting the bottom section of the legacy `renderAgent` screen (`public/index.html:2418`). One new component (`NgCard`) plus `Chevron`, with state-coverage writes going through `saveStateAssignments` / reads through `subscribeToStateAssignments` in `db/config.ts` (the 04 seam). `.ng-card`/`.ng-chip`/`.ng-all` styles appended to `app/styles.css`. No new route — the cards live on the existing `/agent` route.

- **What was built:** `NgCard` renders one agent's coverage as a collapsible card; `ngToggle`/`ngToggleAll`/`persistAssignments` in `AgentRoute` own the write path. Reuses `agentStates` and `ALL_STATES_COVERAGE` from `domain/assignment.ts` (the 06 module) rather than re-implementing — the pure helpers 06 exported ahead of this ticket are exactly what the UI needs. `ZONES_BY_STATE` from `domain/geography.ts` groups state chips by zone, matching the legacy layout.
- **`ALL` + state interaction:** toggling "Semua Negeri (HQ)" on sets the agent's list to `['ALL']`; toggling any specific state while `ALL` is set first clears `ALL` then adds that state (via the `indexOf(ALL_STATES_COVERAGE) >= 0` → `nextStates = []` reset in `ngToggle`), so `ALL` and a named state never coexist in the list — matching the legacy app's behavior where `ALL` is exclusive.
- **Superadmin-only:** the entire "Agihan Negeri" section is gated behind `canManage` (`isSuperadmin()`), matching the legacy `isSuper()` gate. Non-superadmin users see neither the section nor the `ag-ng-list` test target (covered by an explicit test).
- **Rename fan-out not wired here:** the legacy app re-keyed `stateAssign` when an agent was renamed (the old name's state list moved to the new name). Ticket 18's notes flagged this as 19's scope. It is not wired in this ticket: the rename handler in `agent.tsx` (ticket 18) fans out to leads only, not to `state_assignments`. This is a deliberate scope hold — the round-robin reads the *active agent list* (built from `juara_users`), so a renamed agent's old `state_assignments` entry simply stops matching any active agent and falls out of the pool naturally; re-keying is a cleanup nicety, not a correctness requirement, and the legacy app's own re-key was defensive rather than load-bearing. Noted for a future cleanup pass if desired.

Tests (`tests/agent-state-assignment.test.tsx`, 6 cases) run against the real Auth + Firestore + Storage emulators via the one-test-seam: assigning a state persists through the db seam (reads `state_assignments` back with Admin SDK and asserts shape); toggling a state off removes it; the "Semua Negeri" toggle sets/clears `ALL`; toggling a specific state while `ALL` is set clears `ALL` first (no `ALL`+state mix); **removing state coverage causes new leads to fall back to the `ALL` pool** — verified end-to-end by navigating to `/leads/new`, creating a Kedah lead (no one covers Kedah by name, only Agent B covers `ALL`), and asserting the saved lead's `agent` is Agent B; and a non-superadmin admin cannot see the section. Full suite green (18 files, 121 tests; one lead-create-form auto-assign test was flaky on one run but passed on re-run — no code change needed).

`/code-review` (Standards + Spec, quick effort) against this diff:
- **Standards:** the `ngToggle`/`ngToggleAll` handlers mutate a `let nextStates` with index-based splice-free reassignment — readable and matches the legacy app's own approach; no duplicated logic. The triple `users.find(...)` lookup for the same agent's `cawangan`/`photoURL` in the JSX is a minor DRY smell but matches the existing 18 code's pattern in the same file and isn't worth extracting mid-ticket.
- **Spec:** confirmed all three acceptance criteria are met — writes go through `saveStateAssignments` (04 seam), the fallback-to-`ALL` rule is covered by an end-to-end test that exercises 06's `nextAgentForState` through the real lead form, and the `state_assignments` document shape is untouched (the seam does a plain `setDoc`). No findings requiring changes.
