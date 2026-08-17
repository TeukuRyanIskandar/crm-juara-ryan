# 12 — Dashboard (the live version)

**What to build:** A manager can view the dashboard that is actually shipped in production today (not the dead v12 redesign): date-range presets, period-over-period comparison, the zone rollup, and spend/CPL/ROAS rendering as unavailable — never estimated — whenever no real spend data exists for the selected range.

**Blocked by:** 07, 08

**Status:** ready-for-agent

- [x] Each date-range preset produces totals matching the current production dashboard for a known range.
- [x] Period-over-period comparison matches today's output.
- [x] Zone rollup matches today's output.
- [x] Selecting a range with no real spend records shows spend/CPL/ROAS as unavailable, not a computed estimate.
- [x] The unshipped v12 redesign is not present anywhere in the new app.

## Comments

**Implementation notes (2026-08-17):** the dashboard's domain layer shipped ahead of the screen itself, as a separate incremental commit before the route work: three new framework-free modules plus one addition to 03's `date.ts`.

- `app/lib/domain/date.ts` gained `malaysiaDayBounds` — the real instants (UTC `Date`s) at which a Malaysia calendar day begins/ends, computed from the fixed +8h offset so the result never depends on the host's local timezone. This is the primitive every range filter needs.
- `app/lib/domain/dashboard-range.ts` — the shipped dashboard's preset selector and period-over-period comparison, ported from legacy `dashRange`/`previousDashRange`/`dashRangeLabel`/`dateInDashRange`/`daysInclusive` (`public/index.html:1780-1827`, `1882-1886`). Every boundary is a `MalaysiaDateString`, replacing legacy's `myToday()`/`dayStart`/`dayEnd` local-timezone reads.
- `app/lib/domain/dashboard-spend.ts` — the spend/CPL/ROAS join, ported from `spendDashRange`/`cpl`/`roas` (`public/index.html:1841-1850`, `1856-1857`). Enforces this ticket's acceptance rule: with no dated `juara_campaign_history` rows in range (and no exact current-month-to-date fallback), spend/CPL/ROAS are `available: false`/`null`, never an estimate.
- `app/lib/domain/dashboard-metrics.ts` — the KPI set (`leadsDashRange`/`salesDashRange`/`aggDashRange`/`agentDashStat`), the zone rollup, and the top-N mini-leaderboard (`renderDash` inline logic, `public/index.html:1839-1861`, `1982-1990`). Distinct from 07's `dashboard-aggregation.ts`, which is calendar-month-based for the monthly-report screens (tickets 16/17), not the live dashboard's arbitrary date ranges.

Verified with a temporary Vitest file (`tests/tmp-dashboard-domain.test.ts`, 31 cases across range resolution/labels/period-over-period clamping, spend-source precedence and the unavailable rule, and KPI/zone/leaderboard aggregation incl. soft-delete exclusion and role scoping), then deleted per this repo's single-test-seam precedent (tickets 03/05/06/07/11) — the route-level emulator tests for the dashboard screen, which this ticket still owes, will cover the same ground transitively.

**Implementation notes (2026-08-17):** the dashboard screen and its route-level tests landed in this commit, closing the gap noted above.

- **What was built:**
  - `app/routes/_authenticated/index.tsx` — the full live-dashboard port as the `/_authenticated/` index route. URL search params carry the range state (`preset`, `start`, `end`; default `month`), so every preset/custom change is a replace-navigate and the range survives refresh. Renders the filter, four KPI cards (leads/closed/sales/spend with period-over-period growth badges), the targets card, the trend chart, the status donut, the Papan Pendahulu mini-leaderboard, the zone rollup, and the Aktiviti Terkini feed — each with `data-testid`s for the emulator tests. Icons/CSS are inline copies of legacy's, no new deps.
  - `app/lib/domain/dashboard-range.ts` gained `dashboardTrendBuckets` — the daily/monthly bucket switch that powers the trend chart, ported from legacy `dashTrendBuckets` (`public/index.html:1866-1881`).
  - `app/styles.css` gained the dashboard section, `app/components/shell/AppShell.tsx` gained a Dashboard nav link.
  - `tests/dashboard.test.tsx` — 10 emulator tests seeding deterministic Malaysia days via `getMalaysiaToday`/`malaysiaDayBounds`/`addDaysToMalaysiaDateString`.
- **Decisions worth flagging:**
  - The activity feed is deliberately **not** role-scoped, matching legacy exactly — it builds from non-trashed `allLeads` (`public/index.html:1993`), not `visLeads()`. Preserved as-is; a manager-only shortcut exists in the pipeline screen if scoping is ever wanted.
  - Spend is only ever real data: dated `juara_campaign_history` rows in range → 'Rekod spend sebenar mengikut tarikh'; exact current-month-to-date with campaign spend → 'Spend sebenar bulan semasa' fallback; otherwise '—' + warning. Matches `spendSub` (`public/index.html:1927`) and the KPI row (`1946-1955`).
  - CPL renders `'RM ' + cpl` without thousands grouping and spend with `nf` — both matching legacy verbatim (an inconsistency in the source, preserved).
  - The v12 redesign (`public/index.html:4091` onwards) is verified absent by DOM assertions in the tests (`.dash-actual-grid`/`.target-stack`/`.target-item`/`.podium-card` all null) plus the review pass.
- **Verification:** `npm run typecheck` clean; `npm test` green — 11 files, 68 tests (10 new dashboard tests). Dashboard tests seed at Malaysia-midnight boundaries via `adminDb` and assert through the real Firebase client against the emulator, exercising the full subscription→domain→render path.
- **Notes/references:** legacy anchors — live `renderDash` at `public/index.html:1998`; trend `dashTrendBuckets` `1866-1881`; zone rollup inline `1985-1990`; spend source labels around `1927-1953`. `npm test` on this machine needs a JDK ≥ 21 on PATH (firebase-tools requirement); `JAVA_HOME` points at JDK 25.
