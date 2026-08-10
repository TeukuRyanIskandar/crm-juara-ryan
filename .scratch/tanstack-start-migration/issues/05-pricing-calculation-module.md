# 05 — Pricing calculation module

**What to build:** A pure calculation that takes a lead's room mix and whether the school-holiday surcharge applies, and returns the same package price the current app would compute.

**Blocked by:** 02

**Status:** ready-for-agent

- [ ] Matches today's output across a representative set of room-mix combinations, with and without the school-holiday surcharge.
- [ ] Is a pure function with no Firestore or UI dependency, callable from both the lead form and any future automated test.
