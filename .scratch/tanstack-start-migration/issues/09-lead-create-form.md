# 09 — Lead create form: pricing calculation + auto-assignment

**What to build:** A sales agent can create a new lead, with the package price auto-calculated from room mix and school-holiday surcharge as they fill the form, and can pick "auto-assign" to have it round-robin to the right agent for that lead's state.

**Blocked by:** 05, 06, 08

**Status:** ready-for-agent

- [ ] Changing room mix or the school-holiday toggle updates the calculated price live, matching the pricing module (05).
- [ ] Selecting "auto-assign" on save assigns the lead using the round-robin module (06).
- [ ] A newly created lead appears correctly in the leads list (08) and is visible to the correct roles.
- [ ] Room/pax validation matches today's rules (no invalid combinations can be saved).
