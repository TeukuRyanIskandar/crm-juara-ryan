# 01 — Confirm active screens & external-integration usage with stakeholders

**What to build:** Not code — a resolved decision record. Talk to the Juara Travel stakeholders (maintainer/manager) to determine which of the current app's 13 screens are genuinely in active use today (any with no real usage are candidates to drop rather than port), and whether the Google Apps Script lead-intake integration is actually deployed and receiving real leads right now.

**Blocked by:** None — can start immediately

**Status:** ready-for-agent

- [x] A written list of all 13 current screens, each marked "in active use" or "candidate to drop", with the stakeholder's reasoning noted.
- [x] A written yes/no answer on whether the Google Apps Script lead-intake integration is currently deployed and live, and if so, which fields it targets on the `juara_leads` collection.
- [x] Both answers are recorded somewhere the later tickets (18, 19, 20) can reference.

## Comments

**Screen usage (confirmed by maintainer, 2026-08-10):** all 13 screens are actively used day-to-day — none are candidates to drop. Port every screen as scoped in tickets 08–24:

| # | Screen (code name) | Ported by ticket |
|---|---|---|
| 1 | Dashboard (`renderDash`) | 12 |
| 2 | Leads (`renderLeads`) | 08, 09, 10 |
| 3 | Pipeline (`renderPipeline`) | 11 |
| 4 | Team (`renderTeam`) | 13 |
| 5 | After-Sales (`renderAfterSales`) | 23 |
| 6 | Campaigns / Kempen (`renderKempen`) | 14 |
| 7 | Reports / Laporan (`renderLaporan`) | 16, 17 |
| 8 | Agent/User mgmt (`renderAgent`) | 18, 19 |
| 9 | Packages / Pakej (`renderPakej`) | 15 |
| 10 | Recycle Bin (`renderRecycle`) | 22 |
| 11 | Profile / Profil (`renderProfil`) | 21 |
| 12 | Settings (`renderSettings`) | 20 |
| 13 | Notifications (`renderNotif`) | 24 |

**Google Apps Script lead-intake integration (confirmed by maintainer, 2026-08-10):** live and currently sending real leads into `juara_leads`.

- Code-derived caveat for tickets 17/20: the in-app snippet generator (`buildAppsScript()`, `public/index.html:2699`) produces a template where the actual Firestore write is left as a stub comment (`// ... hantar 'lead' melalui UrlFetchApp dengan token servis anda`) rather than a working `UrlFetchApp` call. Whoever deployed the live script therefore completed that call by hand, outside this repo — meaning the live script's exact behavior isn't fully guaranteed to match this template verbatim.
- Fields the generator template targets on `juara_leads`: `name`, `phone`, `negeri`, `pakej`, `pax`, `tarikh`, `campaign`, plus generated `status` ("New"), `value` (0), `createdAt`/`updatedAt`/`date`.
- **Recommendation for ticket 20**: before finalizing the new Apps Script snippet generator, diff the actual live deployed script (in the Google Apps Script console) against this template to confirm no field drift, since the live script was hand-completed and could have deviated.
