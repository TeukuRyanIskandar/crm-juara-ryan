# 19 — Agent-to-state assignment management

**What to build:** A superadmin can assign agents to states, managing the coverage pools that the round-robin auto-assignment module (06) reads from, exactly as today.

**Blocked by:** 01, 02, 04

**Status:** ready-for-agent

- [ ] Assigning an agent to a state updates the coverage data the auto-assignment module (06) reads.
- [ ] Removing an agent's state coverage causes new leads for that state to fall back to the `ALL` pool, per 06's fallback rule.
- [ ] Writes go through the db seam (04) with no changes to the `juara_config/assignments` document's shape.
