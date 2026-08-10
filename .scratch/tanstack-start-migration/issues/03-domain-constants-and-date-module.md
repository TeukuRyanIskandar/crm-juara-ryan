# 03 — Domain constants, lookups & Malaysia-timezone date module

**What to build:** One shared, framework-free set of domain constants (lead statuses, state/zone/branch lookups, the after-sales checklist) and a single date-handling module that reads/writes Malaysia time using one consistent convention everywhere — replacing today's two inconsistent conventions (a UTC-offset trick in one place, local-time getters in another) that produce off-by-one-day errors at month boundaries.

**Blocked by:** 02

**Status:** ready-for-agent

- [ ] Lead statuses, state/zone/branch lookups, and the after-sales checklist are each defined in exactly one place.
- [ ] The date module correctly parses every shape currently stored in Firestore: Firestore Timestamp objects, `{seconds}` objects, native `Date`, and `YYYY-MM-DD` strings.
- [ ] The date module produces the same Malaysia-time day boundary regardless of which of the two old conventions a given piece of legacy data used to assume.
- [ ] A known month-boundary case the old app got wrong is now correct (documented as an intentional, expected discrepancy vs. the old app during parallel-run).
