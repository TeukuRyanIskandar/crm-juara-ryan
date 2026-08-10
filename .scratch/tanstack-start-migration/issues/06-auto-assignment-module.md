# 06 — Round-robin state-based auto-assignment module

**What to build:** Given a lead's state and the current agent coverage data, picks the next agent using the same round-robin logic the current app uses — including falling back to the `ALL` pool when no agent specifically covers that state.

**Blocked by:** 04

**Status:** ready-for-agent

- [ ] Assigns to the correct next agent in rotation for a state that has dedicated coverage.
- [ ] Falls back to the `ALL` pool when no state-specific coverage exists.
- [ ] Rotation state persists through the db seam (04) the same way the current app persists it, so repeated assignments actually round-robin rather than always picking the same agent.
