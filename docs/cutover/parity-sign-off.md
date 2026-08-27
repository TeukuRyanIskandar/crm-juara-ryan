# Per-screen parity sign-off

This is the gate for ticket 26's first acceptance criterion: _"Every ported
screen has a recorded human parity sign-off comparing it against the old app on
the same live data."_ It is **not** an agent-verifiable check — a human must
eyeball each ported screen side-by-side against the live legacy app
(`public/index.html` on Firebase Hosting) running against the same live
Firestore project, on real data, and sign each line.

## How to use this checklist

1. Open the new app and the legacy app side by side, signed in as the same
   user against the same live Firestore project.
2. For each screen below, exercise the same filter / sort / pagination /
   role-scope actions in both apps on the same live data and compare the
   rendered output field-for-field (text, numbers, ordering, role-gated
   controls, empty states).
3. Read the **Notes / known deviations** line first — those are the places a
   difference is *expected* (a deliberate porting decision documented in the
   originating ticket's Implementation notes). Any difference **not** listed
   there is a regression to investigate before signing off.
4. Check the box, sign, and date. A screen is only "signed off" once its box
   is checked and a name + date are filled in.

Order: by ticket number. The ported screens are tickets 08–24.

---

### 08 — Leads list

- **What it ports:** filters, pagination, and role-based lead visibility
  (agent sees own leads; manager/superadmin sees all), with filter/page state
  now reflected in the URL so a refresh or shared link preserves the view.
- **Legacy source:** `renderLeads` (`public/index.html:2026`). *(Ticket 08 has
  no Implementation notes block — it predates the convention; anchors derived
  from the live file.)*
- **New-app route:** `/leads` (`app/routes/_authenticated/leads.tsx`).
- - [ ] human parity verified on live data — signed off by: ________ on ________
- **Notes / known deviations:** URL-driven filter/page state is a deliberate
  *improvement* over legacy's refresh-loses-state behavior (spec user story 5);
  list rendering, filters, pagination, and role visibility match legacy
  behavior. The soft-delete "Padam lead" row action ships with ticket 22.

### 09 — Lead create form

- **What it ports:** the lead-create half of `isiBorangLead`/`openAddLead`/
  `saveLead`, with live package pricing from room mix + school-holiday
  surcharge and round-robin auto-assignment to the lead's state.
- **Legacy source:** `saveLead` create branch (`public/index.html:3316`,
  data at `3330-3357`); `pickAgent` (`public/index.html:1676-1679`).
- **New-app route:** `/leads/new` (`app/routes/_authenticated/leads_.new.tsx`).
- - [ ] human parity verified on live data — signed off by: ________ on ________
- **Notes / known deviations:** the legacy form's upcoming-months `<datalist>`
  suggestion for the "tarikh" field is deliberately **not** ported (cosmetic
  autocomplete, not a validated behavior — ticket 09 notes). Phone is stored
  raw, not through `normalizePhoneMY` (legacy only used the normalized form for
  the length check).

### 10 — Lead edit form

- **What it ports:** the lead-edit half of `isiBorangLead`/`editLead`/
  `saveLead`, reusing ticket 09's `LeadForm` in edit mode, with activity-log
  append and `closedAt` stamped only on a fresh transition into `Closed`.
- **Legacy source:** `saveLead` edit branch (`public/index.html:3316`,
  `3344-3349`); `loadRoomAllocation` (`3194-3203`).
- **New-app route:** `/leads/$leadId/edit`
  (`app/routes/_authenticated/leads_.$leadId.edit.tsx`).
- - [ ] human parity verified on live data — signed off by: ________ on ________
- **Notes / known deviations:** only the customer-name-cell link edit entry
  point is ported (legacy `public/index.html:2065`); the pencil `ic-ed` action
  icon (`public/index.html:2074`) is **not** ported (ticket 10 notes, scoped
  out).

### 11 — Pipeline (drag-and-drop status transitions)

- **What it ports:** `renderPipeline` + the `dragStart`/`dragOver`/`dropCol`/
  `tukarStatus` drag gesture across all seven statuses, with role-based
  visibility and the Closed auto-fill-value + `closedAt` legacy quirk.
- **Legacy source:** `renderPipeline` (`public/index.html:2115-2146`),
  `tukarStatus` (`3386-3396`), `dropCol` (`3526-3538`).
- **New-app route:** `/pipeline` (`app/routes/_authenticated/pipeline.tsx`).
- - [ ] human parity verified on live data — signed off by: ________ on ________
- **Notes / known deviations:** the manager-only "filter by agent" chip row and
  the "+N more / show less" per-column expansion are deliberately **scoped
  out** (legacy features that add complexity without a test requirement —
  ticket 11 notes). The Closed-with-no-value auto-fill uses a *flat*
  package-price × pax formula (matches legacy `tukarStatus`, simpler than the
  lead-form's room-mix-aware calculation) — preserved on purpose.

### 12 — Dashboard (the live version)

- **What it ports:** the **live** `renderDash` (not the dead v12 redesign):
  date-range presets, period-over-period comparison, zone rollup, the
  Papan Pendahulu mini-leaderboard, trend chart, status donut, and the
  Aktiviti Terkini feed, with spend/CPL/ROAS unavailable (never estimated)
  when no real spend data exists.
- **Legacy source:** live `renderDash` (`public/index.html:1905`,
  rendering at `1998`); trend `dashTrendBuckets` (`1866-1881`); zone rollup
  inline (`1985-1990`); spend source labels around `1927-1953`.
- **New-app route:** `/` (`app/routes/_authenticated/index.tsx`).
- - [ ] human parity verified on live data — signed off by: ________ on ________
- **Notes / known deviations:** the activity feed is deliberately **not**
  role-scoped (matches legacy `public/index.html:1993`, builds from
  non-trashed `allLeads`). CPL renders `'RM ' + cpl` without thousands
  grouping and spend with `nf` — both matching legacy verbatim (an
  inconsistency in the source, preserved). The **dead v12 redesign**
  (`public/index.html:4091` onwards) is **not** ported (deliberate — spec
  user story 9). Small expected discrepancies right at Malaysia-month
  edges are expected from the timezone fix (spec user story 21).

### 13 — Team leaderboard

- **What it ports:** the **shipped v14** Team screen ranking agents by
  performance for the current Malaysia month, with zone chip filter,
  per-agent target split across the full roster, podium, and avgClose.
- **Legacy source:** shipped v14 Team screen (`public/index.html:4286-4365`,
  sort at `4302`); pre-v14 `renderTeam` at `2149` (not ported — page-nav
  captured the original function reference).
- **New-app route:** `/team` (`app/routes/_authenticated/team.tsx`).
- - [ ] human parity verified on live data — signed off by: ________ on ________
- **Notes / known deviations:** the shipped v14 screen is ported, not the
  pre-v14 `renderTeam` (same reasoning as ticket 12's dashboard choice). The
  legacy header search box (`S.q` name filter) is deliberately **not** ported
  (the new app hasn't ported a global header search; the zone filter is the
  ported behavior — ticket 13 notes).

### 14 — Campaigns (duplicate detection & merge)

- **What it ports:** `renderKempen`, near-duplicate grouping, the
  "Bersihkan Duplikat" merge, add/edit/delete CRUD, `juara_campaign_history`
  read, month-scoped per-campaign spend/CPL/ROAS, and role-scoped lead counts.
- **Legacy source:** `renderKempen`/`campAktif`/`campSpendFor`/`histSpendMonth`/
  `spendMonthInfo`/`uniqueCampHistory`/`saveCampaign`/`cleanupDuplicateCampaigns`/
  `deleteCampaignAsk` (`public/index.html:2265-2331`, `3586-3625`).
- **New-app route:** `/campaigns` (`app/routes/_authenticated/campaigns.tsx`).
- - [ ] human parity verified on live data — signed off by: ________ on ________
- **Notes / known deviations:** month-scoped spend/CPL/ROAS is deliberately a
  separate module from the dashboard's range-based spend (matching the legacy
  split where `spendMonthInfo` and `spendDashRange` were two separate
  functions). The period-over-period CPL delta (`dCpl`,
  `public/index.html:2274-2276`) is ported.

### 15 — Packages screen (CRUD + image)

- **What it ports:** the Katalog Pakej screen — package CRUD with no schema
  changes to `juara_packages`, plus package-image upload/remove through the
  Storage seam (ticket 27), with role gating (manager edits, superadmin
  deletes).
- **Legacy source:** `savePkg` (`public/index.html:3645`, data at `3649-3650`);
  `slotPilih`/`slotDrop`/`hantarGambar` (`3666-3684`); `slotBuang` (`3676`).
- **New-app route:** `/packages` (`app/routes/_authenticated/packages.tsx`).
- - [ ] human parity verified on live data — signed off by: ________ on ________
- **Notes / known deviations:** image removal **deviates from legacy on
  purpose** — legacy `slotBuang` only cleared `img:''` and orphaned the
  Storage object; the new app clears `img` then best-effort deletes the
  underlying Storage file via ticket 27's `removePackageImage` (ticket 15
  notes). An agent sees no add/edit/delete/upload controls.

### 16 — Monthly report screen (CSV export)

- **What it ports:** `renderLaporan` + the CSV export (`muatTurunExcel`):
  summary KPIs, sales-by-package (zero-sale known packages shown on screen),
  leads-by-campaign, the 6-month comparison table with search filter, and a
  byte-for-byte legacy CSV column layout.
- **Legacy source:** `renderLaporan` (`public/index.html:2333-2414`);
  `muatTurunExcel` (`3770-3807`); `aggMonth`/`last12` (`1643-1659`).
- **New-app route:** `/laporan` (`app/routes/_authenticated/laporan.tsx`).
- - [ ] human parity verified on live data — signed off by: ________ on ________
- **Notes / known deviations:** the on-screen sales-by-package pre-seeds every
  known package at 0 (legacy line 2342) so zero-sale packages still appear; the
  CSV's `Jualan Ikut Pakej` block is **closed-leads-only** (legacy
  `muatTurunExcel` line 3781 starts a fresh `pk = {}`) so zero-sale packages
  do **not** appear in the CSV — both preserved. The PDF export button is
  delivered by ticket 17. Small expected discrepancies at month edges from
  the timezone fix (spec user story 21).

### 17 — Monthly report screen (PDF export)

- **What it ports:** `janaPDF` — the printable HTML document the legacy
  pop-up-window export wrote, opened in a new window and sent to `print()`,
  with the user picking "Save as PDF" from the browser's print dialog.
- **Legacy source:** `janaPDF` (`public/index.html:3808-3844`).
- **New-app route:** `/laporan` (same route as 16 — `app/routes/_authenticated/laporan.tsx`).
- - [ ] human parity verified on live data — signed off by: ________ on ________
- **Notes / known deviations:** no client-side PDF library is introduced; the
  user picks "Save as PDF" from the browser print dialog exactly as today.
  The Jualan Ikut Pakej block in the PDF is closed-leads-only (legacy line
  3811), matching the CSV.

### 18 — User approval & role management

- **What it ports:** `renderAgent` — the agent/user list, pending-access
  approval/reject, role edit (superadmin-only), add agent, and status toggle,
  with the rename fan-out to leads preserved as a serial non-batched loop.
- **Legacy source:** `renderAgent` (`public/index.html:2418`); `saveUser`
  (`3706` → `API.saveUser` `2935`); rename fan-out (`4215`).
- **New-app route:** `/agent` (`app/routes/_authenticated/agent.tsx`).
- - [ ] human parity verified on live data — signed off by: ________ on ________
- **Notes / known deviations:** the rename fan-out re-points **leads only**;
  the legacy app also re-keyed `stateAssign` on rename, which is deliberately
  **not** wired here and lives in ticket 19's scope (ticket 18 notes). The
  "Agihan Negeri" state-assignment cards at the bottom of `renderAgent` are
  **not** ported in this ticket (owned by 19).

### 19 — Agent-to-state assignment management

- **What it ports:** the "Agihan Negeri" state-assignment cards (bottom of
  `renderAgent`), with `ALL`-exclusive coverage writes through the db seam and
  no shape changes to the `juara_config/state_assignments` document.
- **Legacy source:** bottom of `renderAgent` (`public/index.html:2418`);
  `API.saveStateAssign` (`2941-2943`); `stateAssign[n] = st` (`3758`).
- **New-app route:** `/agent` (same route as 18 — `app/routes/_authenticated/agent.tsx`).
- - [ ] human parity verified on live data — signed off by: ________ on ________
- **Notes / known deviations:** the legacy rename re-key of `stateAssign` is
  deliberately **not** wired (ticket 19 notes) — the round-robin reads the
  active agent list (built from `juara_users`), so a renamed agent's old
  `state_assignments` entry stops matching any active agent and falls out of
  the pool naturally; re-keying is a cleanup nicety, not a correctness
  requirement. Toggling a specific state while `ALL` is set clears `ALL` first
  (no `ALL`+state mix) — matches legacy.

### 20 — Settings: monthly targets & Apps Script snippet generator

- **What it ports:** `renderSettings` — the monthly targets form (pax/leads/
  spend/sales) writing `juara_config/targets` through the seam, and the Google
  Apps Script lead-capture snippet generator built from
  `juara_config/assignments` + the live project id, superadmin-only editing.
- **Legacy source:** `renderSettings` (`public/index.html:2649`);
  `simpanSasaran` (`3870-3878` → `API.saveTargets` `2937-2939`);
  `buildAppsScript` (`2699`).
- **New-app route:** `/settings` (`app/routes/_authenticated/settings.tsx`).
- - [ ] human parity verified on live data — signed off by: ________ on ________
- **Notes / known deviations:** settings-specific CSS classes (`st-grid`,
  `st-ic`, `st-t`, `st-s`, `in-lb`, `in-box`, `code-box`, `rd*`) are referenced
  by the route but **not** added to `app/styles.css` — the screen relies on
  inline styles + shared classes, functionally complete and fully tested (a
  CSS-polish pass, deferred per spec's "componentizing the CSS itself is
  explicitly deferred past this migration" — ticket 20 notes). The snippet
  uses the **real** project id (`akmal-crm-2026-c8a29`) per ticket 01's
  integration-confirmed finding, not the emulator's demo project.

### 21 — Profile self-edit

- **What it ports:** `renderProfil` — self-edit of phone, branch (cawangan),
  and profile photo, with the change persisting and surfacing elsewhere (e.g.
  team leaderboard), self-only enforced structurally (no URL param).
- **Legacy source:** `renderProfil` (`public/index.html:2584-2646`);
  `simpanProfil` (`3860-3868`); `hantarFotoProfil` (`3850-3854`);
  `buangFotoProfil` (`3856-3858`).
- **New-app route:** `/profile` (`app/routes/_authenticated/profile.tsx`).
- - [ ] human parity verified on live data — signed off by: ________ on ________
- **Notes / known deviations:** photo removal **deviates from legacy on
  purpose** — legacy `buangFotoProfil` (`public/index.html:3857`) only cleared
  `photoURL` and orphaned the Storage object; the new app clears `photoURL`
  first (user-visible state) then best-effort deletes the Storage object via
  `removeProfilePhoto` (ticket 21 notes — not in spec's preserved-warts list).
  The legacy in-card "Log keluar" link is **not** ported (the AppShell header
  already renders a "Log out" button — deliberate dedupe).

### 22 — Recycle bin: restore/purge leads

- **What it ports:** `renderRecycle` + `askPadam` (soft-delete) + `restoreLead`
  + `purgeAsk` (permanent purge, superadmin-only) + `kosongkanSemua`
  (empty-bin, superadmin-only), with the soft-delete row action on the leads
  list and the Recycle Bin nav link gated to managers.
- **Legacy source:** `renderRecycle` (`public/index.html:2554`); `askPadam`
  (`3398`, write at `3411`); `restoreLead` (`3417`, write at `3419`);
  `purgeAsk` (`3422`); `kosongkanSemua` (`3436`).
- **New-app route:** `/recycle` (`app/routes/_authenticated/recycle.tsx`).
- - [ ] human parity verified on live data — signed off by: ________ on ________
- **Notes / known deviations:** "Kosongkan Semua" ships despite not being one
  of the three checkboxes (part of "exactly as today"); its purge loop stays
  **serial/non-batched** by design — one of spec's explicitly "Deliberately
  preserved warts" (`recycle-bin emptying` — ticket 22 notes). Soft-delete
  lives on the leads-list row only, not the edit form (parity with legacy).
  Restore has no confirm modal (matches legacy).

### 23 — After-sales tracking checklist

- **What it ports:** `renderAfterSales` at the agreed checklist + notes scope:
  closed leads only (role-gated), a search box, the six
  `AFTER_SALES_CHECKLIST` items from the shared constant (03), per-row
  progress, and the `asNote` textarea that auto-saves on blur, with an AS
  done/total chip on the leads list.
- **Legacy source:** `renderAfterSales` (`public/index.html:2208`); inline
  `toggleAfterSalesCheck` write (`3558`); inline `saveAfterSalesNote` write
  (`3563`); `ckCount` (`1687`).
- **New-app route:** `/aftersales` (`app/routes/_authenticated/aftersales.tsx`).
- - [ ] human parity verified on live data — signed off by: ________ on ________
- **Notes / known deviations:** the SVG progress ring, urgency sort by
  `tarikh` departure date, pending/complete/all tabs, and the four stat cards
  are deliberately **out of scope** (the legacy screen's full chrome — ticket
  23 notes); only checklist + notes scope is ported.

### 24 — Notifications (in-memory)

- **What it ports:** the in-memory header notification list — bell + badge +
  dropdown panel (`#np`), with managers notified for every new lead and agents
  only for leads assigned to them (and reassignments to themselves), the first
  snapshot treated as a baseline, and refresh clearing the list.
- **Legacy source:** `#np` panel markup (`public/index.html:1138-1147`,
  `3155-3173`); `notifInit`/`knownAgent` docChanges block (`2851-2869`);
  sign-out clear (`2810`); approval `addNotif` (`3742`).
- **New-app route:** header on every authenticated route
  (`app/components/shell/NotificationsMenu.tsx`).
- - [ ] human parity verified on live data — signed off by: ________ on ________
- **Notes / known deviations:** in-memory, refresh-losing — **deliberately
  preserved** as one of spec's "Deliberately preserved warts" (`in-memory-only,
  refresh-losing notification list` — ticket 24 notes). This is not a
  regression; refreshing the page clears notifications, matching today's
  behavior exactly.

---

When every box above is checked and signed, criterion 1 of ticket 26 is
satisfied. Until then, it remains **awaiting human sign-off**.
