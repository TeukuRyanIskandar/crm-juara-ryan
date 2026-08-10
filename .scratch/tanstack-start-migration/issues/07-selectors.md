# 07 — Selectors: stale-lead detection, campaign de-dup/merge, 12-month aggregation, role-based visibility

**What to build:** The shared read-side logic every list/report screen will reuse: which leads count as "stale" and at what exact day boundary, which campaigns are near-duplicates and how they merge, the rolling 12-month aggregation used by dashboard/reporting, and which leads a given role (agent vs. manager/superadmin) is allowed to see.

**Blocked by:** 03, 04

**Status:** ready-for-agent

- [x] Stale-lead detection matches today's exact day-boundary behavior.
- [x] Campaign de-duplication identifies the same near-duplicate groups the current app's logic finds, and merges them the same way.
- [x] The 12-month rolling aggregation produces the same totals as today's dashboard for a known date range.
- [x] An agent-role query returns only that agent's own leads; a manager/superadmin-role query returns all leads.

## Comments

**Implementation notes (2026-08-10):** Four new framework-free modules under `app/lib/domain/`, plus a small shared numeric-coercion helper:

- `visibility.ts` — `visibleLeads(leads, user)`, ported from the legacy app's `visLeads` (`public/index.html:1594`). This is now the single gate every other selector in this ticket routes `juara_leads` through: it also excludes soft-deleted leads (`deleted !== true`), matching the legacy app's subscription-time split of `allLeads`/`trashedLeads` (`public/index.html:2854-2855`) — 04's `subscribeToLeads` deliberately streams trashed docs too, so nothing upstream of the domain layer does this exclusion.
- `stale-leads.ts` — `staleLeads(leads, user, now)`, `staleDays`, `lastTouchInstant`, ported from the legacy app's `staleLeads`/`senyapHari`/`leadLastTouch` (`public/index.html:1599-1612`). Takes `user` and calls `visibleLeads` internally rather than trusting the caller to pre-filter, matching the legacy function's own inline role check. Last-touch parsing goes through 03's `toInstant` (handling Timestamp/`{seconds}`/Date/string shapes) rather than the legacy app's bare `new Date(raw)`, while preserving its `getFullYear() < 2020` "implausible date" guard and its real-elapsed-time (not Malaysia-calendar-day) day math exactly.
- `campaign-dedup.ts` — `canonicalCampaigns(campaigns)`, `groupCampaignsByName`, `normalizeCampaignName`, ported from the legacy app's `canonicalCampaigns`/`campaignGroups`/`normCampaignName` (`public/index.html:1544-1565`). The actual delete-the-duplicates write action (`cleanupDuplicateCampaigns`, superadmin-only) is a UI/write concern left for ticket 14; this module only produces the merged records and each one's absorbed `_duplicateIds`.
- `dashboard-aggregation.ts` — `aggregateMonth(leads, month, year, user)` and `last12Months(leads, user, now)`, ported from the legacy app's `aggMonth`/`last12` (`public/index.html:1643-1659`). Deliberately excludes the legacy `spend`/`cpl`/`roas` fields — those depend on campaign spend/history data, which is a caller's concern to layer on top once that's wired up (ticket 12 or later), keeping this module scoped to what the leads collection alone determines. Month bucketing goes through 03's `getMalaysiaYearMonth`/`isInMalaysiaMonth`, replacing the legacy app's two different conventions (`curMo()`'s UTC-offset trick and `inMonth`'s bare local-timezone getters) — per ticket 03's precedent, this can bucket a month-boundary lead differently than the legacy app on a non-Malaysia host, which is the same documented, expected discrepancy during parallel-run.
- `numeric.ts` — `toNumber(value)`, a one-line `parseFloat(String(value)) || 0` coercion helper shared by `campaign-dedup.ts` and `dashboard-aggregation.ts`'s new code, and also backfilled into 05's `pricing.ts` (replacing its private `toRate`, same body, no behavior change) so the idiom exists in exactly one place instead of three.

Verified manually (per spec.md's single-test-seam decision — no isolated unit test ships; these selectors will be covered transitively once wired into route-level tests starting at ticket 08/12/14): wrote a temporary Vitest file exercising all four modules — stale-lead inclusion/exclusion at the exact 3-day boundary plus the unknown-last-touch and pre-2020 sentinel cases; campaign de-dup across case/whitespace/dash-variant name collisions with base-record precedence and field backfill from duplicates; single-month and rolling-12-month aggregation totals (cross-checked against each other) including the closed-next-month and different-year-month exclusion cases; and agent/manager/superadmin/no-user visibility scoping — all with soft-deleted leads mixed in throughout to confirm they're excluded everywhere. Deleted the temporary file after confirming all cases passed, per the same precedent tickets 03/05/06 set.

## Code review

Ran `/code-review` (Standards + Spec axes, high effort, via the workflow tool) against this diff before committing. Five findings, all addressed:

- **Confirmed (correctness):** none of the four new modules excluded soft-deleted leads, so once wired to the live Firestore stream (which includes trashed docs per 04's `subscribeToLeads`), dashboard totals and stale-lead lists would have silently included purged leads. Fixed by moving the exclusion into `visibility.ts`'s `visibleLeads`, the shared gate the other three modules now call.
- **Plausible (correctness):** role-based visibility was originally left as a doc-comment convention ("callers must filter first") rather than enforced by the type signature, which a future caller could accidentally bypass. Fixed by having `staleLeads`/`aggregateMonth`/`last12Months` take `user` directly and call `visibleLeads` internally — also a more faithful port, since the legacy `leadsMonth`/`salesMonth` compose `visLeads()` internally rather than trusting the call site.
- **Confirmed (cleanup):** `last12Months` was re-scanning and re-parsing dates across the full `leads` array once per month (O(24N) total). Fixed by bucketing every lead into its Malaysia year-month once via a `Map`, then reading the 12 months of interest off those buckets.
- **Confirmed (cleanup):** the `parseFloat(String(x)) || 0` coercion idiom was duplicated across `campaign-dedup.ts`, `dashboard-aggregation.ts`, and 05's `pricing.ts`. Fixed by extracting `numeric.ts`'s `toNumber` and using it in all three.
- **Confirmed (cleanup):** `campaign-dedup.ts` had a dead `sorted[0].name` fallback in `base.name = String(base.name || sorted[0].name || '').trim()` — `base` is already spread from `sorted[0]`, so the second operand could never be reached. Simplified to `String(base.name || '').trim()`.
