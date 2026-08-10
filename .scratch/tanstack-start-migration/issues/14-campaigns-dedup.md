# 14 — Campaigns screen with duplicate detection & merge

**What to build:** A manager can view the campaigns list, see near-duplicate campaigns flagged, and merge them, exactly as today, so campaign reporting doesn't fragment across near-duplicate entries.

**Blocked by:** 04, 07

**Status:** ready-for-agent

- [ ] The campaigns list surfaces the same duplicate groupings the de-dup selector (07) identifies.
- [ ] Merging two campaigns combines their data the same way the current app does, and the merge write goes through the db seam (04).
- [ ] `juara_campaign_history` behavior is preserved.
