# 06 — Round-robin state-based auto-assignment module

**What to build:** Given a lead's state and the current agent coverage data, picks the next agent using the same round-robin logic the current app uses — including falling back to the `ALL` pool when no agent specifically covers that state.

**Blocked by:** 04

**Status:** ready-for-agent

- [x] Assigns to the correct next agent in rotation for a state that has dedicated coverage.
- [x] Falls back to the `ALL` pool when no state-specific coverage exists.
- [x] Rotation state persists through the db seam (04) the same way the current app persists it, so repeated assignments actually round-robin rather than always picking the same agent.

## Comments

**Implementation notes (2026-08-10):** One new framework-free module, `app/lib/domain/assignment.ts`, ported from the legacy app's `agentStates`/`agentCoversState`/`nextAgentForState` (`public/index.html:1665-1674`):

- `nextAgentForState(agentNames, assignments, state, leads)` — the main export. `agentNames` is the caller's already-built active-agent list (what the legacy app keeps in `ALL_AGENTS`); `assignments` is a `juara_config/state_assignments` document as read through 04's `subscribeToStateAssignments`; `leads` is a `juara_leads` snapshot as read through 04's `subscribeToLeads`. Kept as data in, agent name out — no Firestore or UI dependency, same shape as the pricing module (05).
- `agentStates`/`agentCoversState` are exported too, since 04's coverage document is exactly what ticket 19 (agent-to-state assignment management) will need to read and toggle.
- Pool selection is a single filter over `agentNames` for whoever covers `state` specifically or via `'ALL'`. The legacy app names this as two steps — a state-specific pool, falling back to an `ALL`-only pool when that's empty — but its own second filter can never actually change the result, since `'ALL'` coverage already satisfies the first filter (an `'ALL'`-only pool is always a subset of the first pool, so if the first pool is empty the second is too). Ported here as the one filter that already produces both named behaviors, rather than the literal two-filter shape, after `/code-review` flagged the dead second branch as duplicated/speculative code.
- `assignments` takes `StateAssignments | null` directly, matching what 04's `subscribeToStateAssignments` yields before the config document exists — the caller doesn't need to normalize `null` to `{}` first. Also raised by `/code-review` (spec axis): the original signature required a non-null object, which the db seam doesn't actually guarantee.
- No separate rotation counter is stored. Like the legacy app, position in the pool is re-derived on every call: the (alphabetically sorted, matching the legacy app's plain `.sort()`) pool's index is `count % pool.length`, where `count` is how many of the state's existing leads in the given `leads` snapshot already went to an agent in that pool. This is what "persists through the db seam" means here — there's no dedicated rotation state, only the leads collection itself, so repeated assignments round-robin correctly as long as each pick is written back to `juara_leads` (via 04's `addLead`/`updateLead`) before the next call runs, exactly as today.

  Verified manually (per spec.md's single-test-seam decision — no isolated unit test; this module has no Firestore/UI dependency to exercise, and will be covered transitively once wired into the lead form's route-level tests): reimplemented the legacy algorithm standalone and ran it against the production `stateAssign` seed data (`public/index.html:3004`) across 6 scenarios — a state with dedicated single-agent coverage at 0 and 4 existing leads (mixed pool of that agent plus both `ALL` agents, correctly round-robins across all three rather than sticking to the dedicated agent, matching the legacy algorithm's actual behavior of never excluding `ALL` agents from a state's pool); a state with no dedicated coverage falling back to the two `ALL` agents and round-robining between them across 0 and 3 existing leads; a synthetic multi-agent-per-state case (two state-specific agents plus one `ALL` agent) confirming the sorted-pool indexing; a `null` `assignments` document and an empty agent list, both returning `''`; and a lead with a non-string `agent` field being correctly excluded from the rotation count. Re-ran after the `/code-review` fixes above and confirmed identical outputs.

## Code review

Ran `/code-review` (Standards + Spec axes) against this diff before committing.

- **Standards** flagged the two-step pool-selection filter as Duplicated Code / Speculative Generality, since the second filter was provably dead (verified independently by both reviewers and manually above) — collapsed to the single equivalent filter, as noted above. Also flagged the `''` no-agent sentinel and loose `unknown` field typing as Primitive Obsession — left as-is, since `''` is the legacy app's own "no agent found" signal and callers already need to handle it that way (`pickAgent`, `public/index.html:1677`).
- **Spec** confirmed the round-robin math against two independently hand-traced scenarios and found it correct, and separately caught that `assignments` was typed non-nullable despite 04's `subscribeToStateAssignments` yielding `null` before the document exists — fixed, as noted above. It also questioned exporting `agentStates`/`agentCoversState` ahead of ticket 19's actual need; kept, since they're the natural pure decomposition of the ported logic and cost nothing to expose now (same pattern as `roomRate` alongside `calculatePackagePrice` in the pricing module, 05).
