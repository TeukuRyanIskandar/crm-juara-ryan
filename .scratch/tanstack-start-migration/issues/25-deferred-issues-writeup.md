# 25 — Deferred follow-up issues writeup

**What to build:** Not a code change — a written, prioritized document (checked into the repo) listing every issue found in the current app that this migration deliberately does not fix: the security gaps (missing Firestore/Storage rules, client-side role self-elevation, hardcoded superadmin auto-promotion, unscoped collection subscriptions), data-model fragility, the unbatched serial write loops, the unbounded activity-log array, and any other correctness/performance/hygiene issues found during the source-app survey.

**Blocked by:** None

**Status:** ready-for-agent

- [ ] The document lists each deferred issue with enough detail (what/where/why-deferred) for a future effort to pick up without re-deriving it from scratch.
- [ ] Security-related items are clearly marked as highest priority for an independent follow-up effort.
- [ ] The document is checked into the repository, not left in an ephemeral location.
