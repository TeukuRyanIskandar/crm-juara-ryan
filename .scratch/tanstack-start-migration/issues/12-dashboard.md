# 12 — Dashboard (the live version)

**What to build:** A manager can view the dashboard that is actually shipped in production today (not the dead v12 redesign): date-range presets, period-over-period comparison, the zone rollup, and spend/CPL/ROAS rendering as unavailable — never estimated — whenever no real spend data exists for the selected range.

**Blocked by:** 07, 08

**Status:** ready-for-agent

- [ ] Each date-range preset produces totals matching the current production dashboard for a known range.
- [ ] Period-over-period comparison matches today's output.
- [ ] Zone rollup matches today's output.
- [ ] Selecting a range with no real spend records shows spend/CPL/ROAS as unavailable, not a computed estimate.
- [ ] The unshipped v12 redesign is not present anywhere in the new app.
