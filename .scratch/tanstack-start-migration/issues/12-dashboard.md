# 12 — Dashboard (the live version)

**What to build:** A manager can view the dashboard that is actually shipped in production today (not the dead v12 redesign): date-range presets, period-over-period comparison, the zone rollup, and spend/CPL/ROAS rendering as unavailable — never estimated — whenever no real spend data exists for the selected range.

**Blocked by:** 07, 08

**Status:** ready-for-agent

- [ ] Each date-range preset produces totals matching the current production dashboard for a known range.
- [ ] Period-over-period comparison matches today's output.
- [ ] Zone rollup matches today's output.
- [ ] Selecting a range with no real spend records shows spend/CPL/ROAS as unavailable, not a computed estimate.
- [ ] The unshipped v12 redesign is not present anywhere in the new app.

## Comments

**Implementation notes (2026-08-17):** the dashboard's domain layer shipped ahead of the screen itself, as a separate incremental commit before the route work: three new framework-free modules plus one addition to 03's `date.ts`.

- `app/lib/domain/date.ts` gained `malaysiaDayBounds` — the real instants (UTC `Date`s) at which a Malaysia calendar day begins/ends, computed from the fixed +8h offset so the result never depends on the host's local timezone. This is the primitive every range filter needs.
- `app/lib/domain/dashboard-range.ts` — the shipped dashboard's preset selector and period-over-period comparison, ported from legacy `dashRange`/`previousDashRange`/`dashRangeLabel`/`dateInDashRange`/`daysInclusive` (`public/index.html:1780-1827`, `1882-1886`). Every boundary is a `MalaysiaDateString`, replacing legacy's `myToday()`/`dayStart`/`dayEnd` local-timezone reads.
- `app/lib/domain/dashboard-spend.ts` — the spend/CPL/ROAS join, ported from `spendDashRange`/`cpl`/`roas` (`public/index.html:1841-1850`, `1856-1857`). Enforces this ticket's acceptance rule: with no dated `juara_campaign_history` rows in range (and no exact current-month-to-date fallback), spend/CPL/ROAS are `available: false`/`null`, never an estimate.
- `app/lib/domain/dashboard-metrics.ts` — the KPI set (`leadsDashRange`/`salesDashRange`/`aggDashRange`/`agentDashStat`), the zone rollup, and the top-N mini-leaderboard (`renderDash` inline logic, `public/index.html:1839-1861`, `1982-1990`). Distinct from 07's `dashboard-aggregation.ts`, which is calendar-month-based for the monthly-report screens (tickets 16/17), not the live dashboard's arbitrary date ranges.

Verified with a temporary Vitest file (`tests/tmp-dashboard-domain.test.ts`, 31 cases across range resolution/labels/period-over-period clamping, spend-source precedence and the unavailable rule, and KPI/zone/leaderboard aggregation incl. soft-delete exclusion and role scoping), then deleted per this repo's single-test-seam precedent (tickets 03/05/06/07/11) — the route-level emulator tests for the dashboard screen, which this ticket still owes, will cover the same ground transitively.
