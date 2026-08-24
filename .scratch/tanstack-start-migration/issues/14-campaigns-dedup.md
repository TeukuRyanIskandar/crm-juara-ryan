# 14 — Campaigns screen with duplicate detection & merge

**What to build:** A manager can view the campaigns list, see near-duplicate campaigns flagged, and merge them, exactly as today, so campaign reporting doesn't fragment across near-duplicate entries.

**Blocked by:** 04, 07

**Status:** ready-for-agent

- [x] The campaigns list surfaces the same duplicate groupings the de-dup selector (07) identifies.
- [x] Merging two campaigns combines their data the same way the current app does, and the merge write goes through the db seam (04).
- [x] `juara_campaign_history` behavior is preserved.

## Comments

**Implementation notes (2026-08-24):** New route `/campaigns` (`app/routes/_authenticated/campaigns.tsx`), a new pure domain module `app/lib/domain/campaigns.ts`, plus the shell link and CSS. Ported from the legacy app's `renderKempen`/`campAktif`/`campSpendFor`/`histSpendMonth`/`spendMonthInfo`/`uniqueCampHistory`/`openAddCampaign`/`editCampaign`/`saveCampaign`/`cleanupDuplicateCampaigns`/`deleteCampaignAsk` (`public/index.html:1566-1575`, `1613-1642`, `2265-2331`, `3568-3625`):

- `campaigns.ts`'s month-scoped spend/CPL/ROAS is deliberately separate from ticket 12's `dashboard-spend.ts` (range-based presets): the Kempen screen is always the current Malaysia calendar month and groups spend per campaign, matching the legacy split where `spendMonthInfo` and `spendDashRange` were two separate functions. The duplicated `SpendInfo` shape / source-string constants between the two modules mirror that legacy split and are left parallel on purpose.
- `buildCampaignCleanupPatches` is the write-side of `canonicalCampaigns`'s already-merged state: it produces `{id, patch, duplicateIds}` per duplicate group, where the patch is the normalized name/platform/coerced-spend-budget/backfilled-dates-pakejLink + `updatedAt` stamp. The route loops `updateCampaign` + `deleteCampaign` per patch — both through 04's seam, no new write surface added.
- Role-scoped lead visibility: `monthLeads`/`closedMonthLeads` route through 07's `visibleLeads` (matching legacy `leadsMonth` → `visLeads()`), so an agent's "Lead Dari Iklan" KPI, per-card lead counts, CPL, and ROAS only ever reflect their own leads. A manager/superadmin sees everyone's.
- Period-over-period CPL delta: the CPL KPI sub-line shows the ↑/↓ percent vs the previous Malaysia calendar month (`dCpl` in legacy `public/index.html:2274-2276`), falling back to `spendInfo.source` when there's no prior-month baseline.
- Add/edit modal: writes go through 04's existing `addCampaign`/`updateCampaign` directly — no `saveCampaign` upsert wrapper was added to the seam (04 enumerated `addCampaign`/`updateCampaign` as the surface; a wrapper would have enlarged it). The modal stamps `createdAt` on add only (legacy `saveCampaign` line 3595). A duplicate-name clash guard blocks saving a name that normalizes to an existing canonical's name (legacy line 3590-3591). Delete is superadmin-only and goes through a confirm modal.
- `juara_campaign_history` is read through 04's `subscribeToCampaignHistory` (read-only, as in legacy). `uniqueCampHistory` dedups rows by normalized campaign name + Malaysia calendar day, most-recently-touched wins — ported verbatim. The date-key uses 03's `toMalaysiaDateString` instead of legacy's local-time getters, per spec.md's single-date-convention decision.

Tests: `tests/campaigns.test.tsx` (10 tests) — canonical grouping hides duplicates + dup-count note; Bersihkan Duplikat merges (canonical updated with backfilled fields, duplicate deleted, leads untouched); history wins over live `c.spend` for per-month and per-card spend; role gating (agent: no add/cleanup buttons; manager: add but no cleanup); add writes through seam + new campaign appears; clash guard blocks duplicate-normalized name; superadmin delete via edit modal; Aktif/Tamat chip filtering by `dateEnd` vs today; and agent-scoped lead counts. The pure `buildCampaignCleanupPatches`/`campAktif`/`campSpendFor`/`histSpendMonth` logic was verified with a temporary Vitest file (dash-variant normalization, history-vs-live fallback, backfill precedence, no-op when no duplicates) per spec.md's single-test-seam decision, then deleted once the route-level tests covered the same ground transitively — matching tickets 03/05/06/07/11's precedent.

`/code-review` (high effort, two parallel axes): Spec axis caught three real gaps — (1) lead counts weren't role-scoped through `visibleLeads` (an agent would have seen every other agent's leads in the KPIs — fixed by routing `monthLeads` through 07's `visibleLeads`); (2) the period-over-period CPL delta was dropped vs legacy (fixed by porting `dCpl`); (3) a `saveCampaign` upsert wrapper had been added to 04's seam beyond what that ticket signed off (fixed by calling `addCampaign`/`updateCampaign` directly). Standards axis flagged that `tsr generate` had silently stripped the trailing `declare module '@tanstack/react-start'` Register block from `routeTree.gen.ts` — restored (unrelated to the new route; a generator quirk, but the block is needed for the app's SSR type registration).
