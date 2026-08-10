# 03 — Domain constants, lookups & Malaysia-timezone date module

**What to build:** One shared, framework-free set of domain constants (lead statuses, state/zone/branch lookups, the after-sales checklist) and a single date-handling module that reads/writes Malaysia time using one consistent convention everywhere — replacing today's two inconsistent conventions (a UTC-offset trick in one place, local-time getters in another) that produce off-by-one-day errors at month boundaries.

**Blocked by:** 02

**Status:** ready-for-agent

- [x] Lead statuses, state/zone/branch lookups, and the after-sales checklist are each defined in exactly one place.
- [x] The date module correctly parses every shape currently stored in Firestore: Firestore Timestamp objects, `{seconds}` objects, native `Date`, and `YYYY-MM-DD` strings.
- [x] The date module produces the same Malaysia-time day boundary regardless of which of the two old conventions a given piece of legacy data used to assume.
- [x] A known month-boundary case the old app got wrong is now correct (documented as an intentional, expected discrepancy vs. the old app during parallel-run).

## Comments

**Implementation notes (2026-08-10):** Four new framework-free modules under `app/lib/domain/`:

- `lead-status.ts` — `LEAD_STATUSES` (`public/index.html:1449`), `LeadStatus` type, `isLeadStatus` guard.
- `geography.ts` — `STATES` (`NEGERI_LIST`, `public/index.html:1470`), `ZONES_BY_STATE` + `zoneForState()` (`ZON_NEGERI`/`NEG2ZON`, `public/index.html:1471-1479`), `BRANCHES_BY_ZONE` + `zoneForBranch()` + `BRANCH_COUNT` (`CAWANGAN_ZON`, `public/index.html:1480-1493`). Ported verbatim, including the legacy app's own inconsistency where branch zones are named `'Zon Tengah'` etc. while state zones are named `'Tengah'` etc. — not reconciled, since only the date-convention inconsistency was in scope here.
- `after-sales.ts` — `AFTER_SALES_CHECKLIST` (`AS_CHECKLIST`, `public/index.html:1496`), for ticket 23 to consume.
- `date.ts` — the single Malaysia-time convention, replacing both legacy conventions found in the codebase: the "+8h then read UTC/ISO getters" trick (`nowMY`/`toMYDateStr` in `index (11).html:1041-1047`, `public/index.html:1580`) and the "local `Date#getMonth()`/`getFullYear()`" convention (`inMonth`, `public/index.html:1592`) that implicitly assumed the host machine's local timezone was already Malaysia's. The new module reads calendar fields via `Intl.DateTimeFormat` pinned to `Asia/Kuala_Lumpur`, so the result no longer depends on the host's local timezone at all. `YYYY-MM-DD` strings (no time-of-day) are treated as already being a Malaysia calendar day and returned as-is rather than converted.

  Verified manually (this module has no isolated unit test — per the spec's single-test-seam decision, pure domain logic here is exercised transitively once wired into routes starting at ticket 07):
  - All four input shapes for the same instant (`2024-01-31T20:00:00.000Z` / native `Date` / `{seconds}` / Firestore-Timestamp-like `{toDate}`) resolve to the same Malaysia calendar day, `2024-02-01`.
  - `'2024-01-31'` (date-only string) resolves to `2024-01-31`, unchanged.
  - **The month-boundary case:** a lead with `createdAt: '2024-01-31T20:00:00.000Z'` (20:00 UTC on Jan 31 = 04:00 MYT on Feb 1) is now correctly bucketed into **February 2024**. The old app's `inMonth`/`parseCRMDate` path (`public/index.html:1580-1592`), run anywhere other than a machine already set to `Asia/Kuala_Lumpur` (e.g. a UTC build/server), would have read `.getMonth()`/`.getFullYear()` in that host's local timezone and bucketed the same lead into **January** instead. This is the documented, expected discrepancy vs. the old app at month boundaries during parallel-run.
  - `toInstant(null)` / `toInstant('not-a-date')` both return `null` rather than an `Invalid Date`.
