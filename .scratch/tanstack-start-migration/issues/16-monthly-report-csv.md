# 16 — Monthly report screen: CSV export

**What to build:** A manager can generate the monthly report and export it as CSV, matching today's report contents and file format.

**Blocked by:** 07, 08, 14

**Status:** done

- [x] The report's on-screen figures match today's monthly report for a known month.
- [x] The exported CSV's columns and values match today's CSV export (allowing for the intentional timezone-fix discrepancies noted in ticket 03).

## Comments

**Implementation notes (2026-08-24):** New route `/laporan` (`app/routes/_authenticated/laporan.tsx`), a new pure domain module `app/lib/domain/monthly-report.ts`, plus the shell link and CSS. Ported from the legacy app's `renderLaporan`/`muatTurunExcel`/`laporanRec`/`aggMonth`/`last12` (`public/index.html:2333-2414`, `3770-3807`, `1643-1659`):

- `monthly-report.ts` reuses `last12Months`/`aggregateMonth` from `dashboard-aggregation.ts` (which already apply role-based visibility via `visibleLeads`) for leads/closed/pax/sales totals, then layers spend/CPL/ROAS on top via `spendMonthInfo` from `campaigns.ts` — the same source the legacy `aggMonth` used. A shared `cplRoas` helper deduplicates the spend→CPL/ROAS derivation across `reportMonthAggregate` and `last12ReportMonths`.
- `closedMonthLeads`/`createdMonthLeads` route through the shared `visibleLeads` gate (not a reimplementation), so an agent sees only their own leads' figures in the summary KPIs, sales-by-package, leads-by-campaign, and 6-month table.
- The on-screen `salesByPackage` pre-seeds every known package at 0 (matching legacy `renderLaporan` line 2342), so zero-sale known packages still appear with bars. The CSV's `Jualan Ikut Pakej` block, however, is closed-leads-only (matching legacy `muatTurunExcel` line 3781, which starts a fresh `pk = {}`), so zero-sale packages do NOT appear in the CSV — the route builds a separate un-seeded map for the CSV.
- The 6-month comparison table has a search filter (`?q=…`) matching legacy `S.q` (line 2369-2370), with the `"Tiada bulan sepadan"` empty state. URL search params: `month` (`YYYY-M`, 0-indexed month, matching legacy `S.laporan.month`) and `q`.
- The PDF export button (`janaPDF`) is deferred to ticket 17 per the ticket title and acceptance criteria being CSV-only.
- CSS ported 1:1 from the legacy inline `<style>` blocks: `.wrap18`, `.btn-o`, `.lp-*`, `.sr-*`, `.tm-brow`/`.tm-blb`/`.tm-bval`, `.mini-bar`, `.tblwrap`/`.tbl`, `@keyframes fadeUp`, plus `.lp-toast` and `.lp-chev` and the mobile breakpoint rules.

Tests: `tests/monthly-report.test.tsx` (4 tests) — on-screen figures for a seeded known month (summary KPIs, sales-by-package including zero-sale known packages, leads-by-campaign, 6-month table row); CSV export triggers download + toast with byte-for-byte legacy column layout (title row, Ringkasan, Jualan Ikut Pakej closed-leads-only, Lead Ikut Kempen, 6-month table with full `x.label`); agent role-scoping (agent sees only own leads); month selector switches the displayed month. The pure `buildMonthlyCsv` column layout was verified with a temporary Vitest file (BOM, `csvRow` quoting, empty-row separators as bare `\r\n`, full `x.label` in the 6-month table, empty CPL/ROAS cells as `""`), deleted after the route-level tests covered the same ground transitively — per spec.md's single-test-seam decision and the ticket 03/05/06/07/11/14 precedent.

`/code-review` (high effort, two parallel axes): Spec axis caught two real gaps — (1) the CSV's Jualan Ikut Pakej block had been pre-seeded with zero-sale known packages, contradicting legacy `muatTurunExcel` line 3781 which builds from closed leads only (fixed by building a separate un-seeded map in `handleDownloadCsv`); (2) the 6-month comparison table's search filter (`S.q`) was missing (fixed by adding the `q` URL search param, `enamFiltered`, the search input, and the `"Tiada bulan sepadan"` empty state). Standards axis flagged that `closedMonthLeads`/`createdMonthLeads` reimplemented the role-visibility predicate inline instead of routing through the shared `visibleLeads` gate (fixed), and that the spend→CPL/ROAS block was duplicated across `reportMonthAggregate` and `last12ReportMonths` (fixed by extracting `cplRoas`).
