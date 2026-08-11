# 09 — Lead create form: pricing calculation + auto-assignment

**What to build:** A sales agent can create a new lead, with the package price auto-calculated from room mix and school-holiday surcharge as they fill the form, and can pick "auto-assign" to have it round-robin to the right agent for that lead's state.

**Blocked by:** 05, 06, 08

**Status:** ready-for-agent

- [x] Changing room mix or the school-holiday toggle updates the calculated price live, matching the pricing module (05).
- [x] Selecting "auto-assign" on save assigns the lead using the round-robin module (06).
- [x] A newly created lead appears correctly in the leads list (08) and is visible to the correct roles.
- [x] Room/pax validation matches today's rules (no invalid combinations can be saved).

## Comments

**Implementation notes (2026-08-11):** New route `/leads/new` (`app/routes/_authenticated/leads_.new.tsx` — trailing underscore so TanStack Router doesn't nest it under `leads.tsx`'s layout, which has no `<Outlet/>`), rendering a new `LeadForm` component (`app/components/leads/LeadForm.tsx`), plus a "Tambah Lead" entry link on the leads list. Ported from the legacy lead-create half of `isiBorangLead`/`openAddLead`/`saveLead` (`public/index.html:3274-3361`):

- Live pricing: room-mix pax, package selection, and the school-holiday checkbox each call `calculatePackagePrice` (05) through a `valueTouched` flag that mirrors the legacy `dataset.touched`/`pricingChanged()` pair exactly — any pricing-relevant field change clears `touched` and recalculates, overwriting a manual edit to the value field, same as today.
- Auto-assign: a manager's "Auto ikut negeri" resolves via `nextAgentForState` (06), falling back to the first active agent when the state has no covering pool — a straight port of legacy `pickAgent` (`public/index.html:1676-1679`), which wasn't itself in scope for ticket 06.
- Room/pax validation: a new pure module, `app/lib/domain/room-mix.ts`, ports `syncPaxTotal`/`getBilikDetail`/`agihSemuaB4` (`public/index.html:3182-3230`); `saveLead`'s allocated-vs-total-pax check (`public/index.html:3325-3328`) blocks submission with the same message.
- `app/lib/domain/phone.ts` extracts `normalizePhoneMY` out of `login.tsx` so both the request-access form and the lead form validate against one copy instead of two.
- `pricing.ts`'s `PricingPackage` and `assignment.ts`'s `AssignableLead` each gained an index signature (matching `visibility.ts`'s `OwnedLead` pattern) — this ticket is their first real call site, and TypeScript's weak-type check rejected passing a real `PackageRecord`/`LeadRecord` through without one, despite both tickets' comments claiming no cast would be needed.
- Deliberately not ported: the legacy form's upcoming-months `<datalist>` suggestion for the "tarikh" field (cosmetic autocomplete, not a validated behavior, not in this ticket's acceptance criteria).

  Tests: `tests/lead-create-form.test.tsx`, route-level against the Firebase emulator per spec.md's single-test-seam decision (7 tests) — live price recalculation across room-mix/package/surcharge changes, room/pax mismatch rejection, name-length rejection, round-robin auto-assign (including a regression case confirming a trashed lead doesn't skew the count), and a newly created lead appearing in the leads list for the agent it was assigned to with its phone number preserved verbatim.

  `/code-review` (high effort, workflow-backed) caught five issues, all fixed: (1) the phone field was being persisted through `normalizePhoneMY` instead of stored raw — legacy only ever used the normalized form for the length check, never for the write; (2) the round-robin count was reading the raw `subscribeToLeads` stream including trashed leads, double-counting them against an agent — now filtered through `visibleLeads(leads, null)` before counting, matching legacy's `allLeads`-only rotation; (3) auto-assign had no guard against resolving to an empty agent if a manager submitted before the users subscription's first snapshot arrived, which would silently write a permanently-unassigned lead — submission now blocks with an error in that case; (4) regenerating `routeTree.gen.ts` via the bare `tsr generate` CLI (this ticket's `npm run generate-routes` step) silently dropped the pre-existing `@tanstack/react-start` `Register` SSR augmentation that only the Vite plugin emits — fixed by regenerating once via `vite build` instead, worth remembering for every future ticket that adds a route; (5) a `bilikDetailToRoomMix` helper (meant for ticket 10's edit form) shipped dead and untested — removed, left for ticket 10 to add when it's actually needed.
