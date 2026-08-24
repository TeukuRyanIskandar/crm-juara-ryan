# 17 — Monthly report screen: PDF export

**What to build:** From the same monthly report screen (16), a manager can export the report as a PDF matching today's PDF layout and content.

**Blocked by:** 16

**Status:** done

- [x] The exported PDF contains the same sections/figures as today's PDF export.
- [x] PDF export is available from the same report screen delivered in 16, not a separate route.

## Comments

**Implementation notes (2026-08-24):** Added `buildMonthlyPdfHtml` to `app/lib/domain/monthly-report.ts` — a pure builder that returns the exact printable HTML document the legacy `janaPDF` (`public/index.html:3808-3844`) wrote into a pop-up window before calling `print()`. The route's new `handleDownloadPdf` opens `window.open('', '_blank', 'width=900,height=1000')`, writes the HTML, closes, then `focus()`/`print()` after 350ms — the same path today's export takes (no client-side PDF library is introduced; the user picks "Save as PDF" from the browser's print dialog, exactly as today). A "Jana Laporan PDF" `.btn-b` button is added to the same `lp-bar` as the CSV button, on the same `/laporan` route delivered in 16 — no separate route.

The builder ports the legacy helpers 1:1: `nf`/`fmtRM` (`'RM ' + nf(n)`), `fmtHari` (`HARI[d.getDay()] + ', ' + d.getDate() + ' ' + MON[d.getMonth()] + ' ' + d.getFullYear()`), and `esc` (HTML-escape `&<>"'`), plus the `HARI` day-name array. `now` and `userName` are parameters so the footer's "Dijana pada … oleh …" is deterministic in tests.

The Jualan Ikut Pakej block in the PDF is closed-leads-only — matching legacy `janaPDF` line 3811, which builds `pk = {}` from closed leads and does *not* pre-seed from `allPkgs` (zero-sale known packages don't appear, unlike the on-screen breakdown). To avoid duplicating the closed-leads map construction across `handleDownloadCsv` and `handleDownloadPdf`, the closed-leads-only map was lifted into a shared `pkClosed` `useMemo` that both exporters read (the CSV's insertion-order iteration and the PDF's sales-desc sort are preserved inside their respective builders, matching legacy).

Tests: `tests/monthly-report.test.tsx` (+2, 6 total) — PDF export writes the legacy printable HTML to the pop-up (title, sub heading, KPI cards Jualan/Pax/Leads/Close/ROAS with the same figures, Jualan Ikut Pakej closed-leads-only rows, Perbandingan 6 Bulan table ending at the current month with the full `x.label`, footer attribution to the signed-in manager) and shows the success toast; pop-up blocked → "Sila benarkan pop-up untuk jana PDF" toast. `window.open` is stubbed via `vi.spyOn` to capture the written HTML.

Note: running the test suite requires JDK 21+ on `PATH` (firebase-tools refuses Java 17). Set `JAVA_HOME\bin` ahead of the system `java` if `npm test` fails with "firebase-tools no longer supports Java version before 21".
