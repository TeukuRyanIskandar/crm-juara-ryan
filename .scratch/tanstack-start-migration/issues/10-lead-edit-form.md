# 10 — Lead edit form: field updates + activity log

**What to build:** A sales agent or manager can open an existing lead and edit its fields, with each change appended to that lead's activity log exactly as today.

**Blocked by:** 09

**Status:** ready-for-agent

- [x] Editing a lead's fields persists the change through the db seam (04) and is reflected immediately in the leads list (08).
- [x] Each edit appends an entry to the lead's in-document activity log, matching today's log-entry shape.
- [x] Editing price-relevant fields (room mix, surcharge) recalculates price using the same module as lead creation (05).

## Comments

**Implementation notes (2026-08-11):** New route `/leads/$leadId/edit` (`app/routes/_authenticated/leads_.$leadId.edit.tsx`), reusing ticket 09's `LeadForm` component with a new optional `lead` prop that switches it from create to edit mode. Ported from the legacy lead-edit half of `isiBorangLead`/`editLead`/`saveLead` (`public/index.html:3274-3361`), which the legacy form shares with lead creation:

- Field hydration: when `lead` is passed, every field initializes from the existing document instead of a blank/default value, including `bilikDetailToRoomMix` (`app/lib/domain/room-mix.ts`) — a straight port of `loadRoomAllocation` (`public/index.html:3194-3203`) that ticket 09 had already built and tested for but left unwired, per its own comment.
- Activity log + `closedAt`: on save, an edit appends one entry to the lead's existing `activityLog` — `Status → X` when the status changed, else the generic `Lead dikemaskini` — and only stamps `closedAt` the moment a lead newly transitions into `Closed`, never rewriting it on a later edit. A straight port of `saveLead`'s edit branch (`public/index.html:3344-3349`).
- Live pricing: the create form's existing `valueTouched`/pricing-recalculation effect needed no changes — every pricing-relevant field handler already resets `valueTouched` to `false` unconditionally, so it recalculates on the next change regardless of whether the initial load treated the lead's persisted value as "touched" (matching legacy `pricingChanged()`'s unconditional `delete dataset.touched`).
- Reachability: the leads list's customer-name cell is now a link to the edit route (`.ld-name-link`, ported from the legacy `ld-name-link` CSS), matching one of legacy's two edit entry points (`public/index.html:2065`); the other (a pencil `ic-ed` action icon, `public/index.html:2074`) was never ported in ticket 08's list screen and stays out of scope here.
- Visibility: an agent opening a lead they can't see (not theirs, or soft-deleted) resolves to a "not found" state via the same `visibleLeads` gate used everywhere else, rather than a separate permission check.
- A shared `useLeadFormData` hook (`app/lib/hooks/use-lead-form-data.ts`) was pulled out of the create route's data-loading and reused by the new edit route, since both need the identical five subscriptions and derived agent/campaign/assignable-lead lists — avoided duplicating that wiring across two files from the start rather than letting it drift.

  Tests: `tests/lead-edit-form.test.tsx` (6 tests) — edited fields persisting and reflected in the leads list, the generic vs. status-transition log message, `closedAt` stamped only on newly closing, live price recalculation on edit despite a manually-set starting value, room/pax validation still blocking save, and an agent being blocked from opening another agent's lead.

  `/code-review` (high effort, two parallel axes): Spec axis found no gaps. Standards axis flagged duplicated data-loading between the two lead-form routes (fixed via the `useLeadFormData` hook above) and a minor duplicated `closedAt`-stamping shape in the form's submit handler (fixed by unifying the create/edit paths around one `previousStatus: LeadStatus | null` variable).
