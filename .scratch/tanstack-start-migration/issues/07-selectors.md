# 07 — Selectors: stale-lead detection, campaign de-dup/merge, 12-month aggregation, role-based visibility

**What to build:** The shared read-side logic every list/report screen will reuse: which leads count as "stale" and at what exact day boundary, which campaigns are near-duplicates and how they merge, the rolling 12-month aggregation used by dashboard/reporting, and which leads a given role (agent vs. manager/superadmin) is allowed to see.

**Blocked by:** 03, 04

**Status:** ready-for-agent

- [ ] Stale-lead detection matches today's exact day-boundary behavior.
- [ ] Campaign de-duplication identifies the same near-duplicate groups the current app's logic finds, and merges them the same way.
- [ ] The 12-month rolling aggregation produces the same totals as today's dashboard for a known date range.
- [ ] An agent-role query returns only that agent's own leads; a manager/superadmin-role query returns all leads.
