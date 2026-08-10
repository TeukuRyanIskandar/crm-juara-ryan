# 10 — Lead edit form: field updates + activity log

**What to build:** A sales agent or manager can open an existing lead and edit its fields, with each change appended to that lead's activity log exactly as today.

**Blocked by:** 09

**Status:** ready-for-agent

- [ ] Editing a lead's fields persists the change through the db seam (04) and is reflected immediately in the leads list (08).
- [ ] Each edit appends an entry to the lead's in-document activity log, matching today's log-entry shape.
- [ ] Editing price-relevant fields (room mix, surcharge) recalculates price using the same module as lead creation (05).
