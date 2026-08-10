# 26 — Cutover: per-screen parity sign-off + single primary-URL switch

**What to build:** Not new features — the deliberate act of ending the migration: a human parity sign-off for every ported screen against the live old app, followed by one explicit switch of the primary URL to the new app, with the old app kept live at a fallback URL for a rollback window before being frozen.

**Blocked by:** 08, 09, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24

**Status:** ready-for-agent

- [ ] Every ported screen has a recorded human parity sign-off comparing it against the old app on the same live data.
- [ ] New-app writes are confirmed to match the old app's document shape field-for-field for each collection.
- [ ] The primary URL switch happens as a single deliberate step, not a per-route/gradual toggle.
- [ ] The old app remains reachable at a fallback URL for an agreed rollback window before being frozen.
- [ ] `public/index.html` was never edited during the entire migration up to this point.
