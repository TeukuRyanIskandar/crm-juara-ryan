Status: ready-for-agent

# Migrate Juara Travel CRM to TanStack Start

## Problem Statement

The CRM that runs Juara Travel's sales operation is a single 4,372-line `public/index.html` file — all markup, ~640 lines of inline CSS, and 232 functions across 7 inline `<script>` blocks, deployed as a static site to Firebase Hosting. It was built by prompting an AI, and every feature since has been added by one-off `apply_*.mjs` scripts that do regex string-replacement on the deployed HTML and write the result back over itself. There is no build step, no router, no module system, no tests, and the git history is a single commit.

This has real, observable consequences today, not just aesthetic ones:

- A whole screen is silently dead. A patch (`v12`) redefined the dashboard render function via `window.renderDash = ...`, but the page-navigation table had already captured the *original* function reference when the file parsed, so the redesigned dashboard has never rendered for any user. A later patch author hit the identical bug for the Team screen and manually worked around it; no one ever did the same for Dashboard, so it has quietly been dead code since it shipped.
- The app has no URL state — refreshing the page always returns to the dashboard, and no view is linkable or shareable.
- Every render recomputes every aggregate (12-month rollups, CPL/ROAS, leaderboards, zone splits) from the full unpaginated dataset, held in seven module-level array caches, on every single re-render.

The person now responsible for this codebase inherited it from a friend and needs to be able to safely add features and fix bugs, which the current structure does not allow.

## Solution

Port the app to TanStack Start with React and TypeScript, preserving current behavior, while introducing the structural seams the app has never had: real routes with URL-driven state, a single typed module boundary for all Firestore access, and componentized screens in place of `innerHTML` string templates. The migration runs as a parallel deployment against the same live Firestore — the existing app keeps running unmodified on Firebase Hosting for the entire migration, and the new app is adopted screen-by-screen until a single final cutover.

Two significant, deliberately-scoped exclusions:

- **Firestore/Storage security rules are out of scope for this effort.** The current app has no rules committed and has a real privilege-escalation path (see Out of Scope), but fixing that is being treated as an independent, later effort so it doesn't block or complicate this migration.
- **Agent identity stays a display-name string**, not a stable ID, for the duration of the migration, to preserve write compatibility between the old and new app while both are live against the same collections.

## User Stories

1. As the maintainer, I want the app's business logic organized into typed modules instead of 232 global functions, so that I can find and safely change one piece of behavior without risking every other screen.
2. As the maintainer, I want a single module that owns all Firestore reads and writes, so that a future security fix (server-side query scoping, validation) touches one layer instead of every screen.
3. As a sales agent, I want to log in with my Google account exactly as I do today, so that the switch to the new app requires no new credentials or process.
4. As a sales agent, I want the leads list, filters, and pagination to work the same as today, so that my daily workflow isn't disrupted.
5. As a sales agent, I want a filtered/paginated leads view to be a real URL, so that refreshing the page or sharing a link doesn't lose my place.
6. As a sales agent, I want to drag a lead between pipeline stages exactly as today, so that updating a lead's status stays a one-action gesture.
7. As a sales agent, I want the lead form to auto-calculate the package value from room mix and school-holiday surcharge exactly as today, so that pricing stays consistent without manual math.
8. As a sales agent, I want to pick "auto-assign" on a lead and have it round-robin to the right agent for that state exactly as today, so that lead distribution stays fair.
9. As a manager, I want to see only the dashboard that is actually live today (not the unshipped v12 redesign), so that the migration doesn't introduce an unreviewed surprise change to what I see daily.
10. As a manager, I want the dashboard's date-range presets, period-over-period comparison, leaderboard, and zone rollup to match today's numbers, so that I can trust the reporting during the transition.
11. As a manager, I want spend/CPL/ROAS to keep showing as blank/unavailable when there's no real spend data, rather than an estimate, so that the reports don't quietly start lying about ad performance.
12. As a manager, I want the campaign screen's duplicate-campaign detection and merging to keep working, so that campaign reporting doesn't fragment across near-duplicate entries.
13. As a manager, I want the monthly report's CSV export and PDF export to keep working, so that reporting workflows outside the app aren't broken.
14. As a superadmin, I want to manage users, approve pending access requests, and assign agents to states exactly as today, so that team administration isn't disrupted.
15. As a superadmin, I want to set monthly targets and generate the Google-Apps-Script lead-capture snippet exactly as today, so that the external lead-intake pipeline keeps working.
16. As any user, I want to restore or permanently purge leads from the recycle bin exactly as today, so that lead lifecycle management isn't disrupted.
17. As any user, I want to edit my own profile (phone, branch, photo) exactly as today, so that self-service account management isn't disrupted.
18. As the maintainer, I want the old app to remain fully deployable and untouched throughout the migration, so that a stalled or partially-done migration never puts production at risk.
19. As the maintainer, I want each ported screen to run in parallel against the same live Firestore data as the old screen, so that I can verify parity directly rather than trusting a rewrite blind.
20. As the maintainer, I want a single, explicit final cutover step (not a per-route toggle), so that the moment of switchover is a deliberate, reversible decision rather than an ambiguous gradual drift.
21. As the maintainer, I want the timezone-handling inconsistency in the current app (two different Malaysia-time conventions producing off-by-one-day errors at month boundaries) fixed as part of the port, so that date-boundary bugs aren't carried forward — with the understanding that this may cause small, expected discrepancies against the old app's numbers right at month edges during parallel verification.
22. As the maintainer, I want the still-useful data-maintenance scripts (audit/backfill/cleanup) preserved and organized, so that operational tooling isn't lost in the migration.
23. As the maintainer, I want a written, prioritized list of the issues found in the current app that are *not* being fixed by this migration (security gaps, data-model fragility, unbatched writes, unbounded fields), so that they're planned as deliberate follow-up work instead of forgotten.

## Implementation Decisions

- **Framework**: TanStack Start, React, TypeScript.
- **Hosting**: Vercel (best-supported TanStack Start deployment target; assumed, flagged as an open item to confirm — Firebase App Hosting is the fallback if staying on a single vendor outweighs framework-support maturity).
- **Database**: Firestore, unchanged. No data migration, no schema changes to existing collections during this effort.
- **Firebase SDK**: standardize on the npm `firebase` package (already declared in `package.json` at `^12` but currently unused — the live app instead loads `10.12.0` from the gstatic CDN via dynamic `import()`). Resolve this version mismatch as part of Phase 0.
- **Module layout**:
  - `app/routes/` — file-based routes. An authenticated layout route owns the shell (sidebar, header, notifications); a login route handles the unauthenticated state.
  - `app/lib/db/` — the single seam. Every Firestore read and write in the entire app goes through one module per collection (`leads`, `users`, `campaigns`, `packages`, `config`). No component or route calls the Firestore SDK directly. This is the load-bearing decision in the whole migration: it's what makes a future security/server-side fix a contained change instead of another full rewrite.
  - `app/lib/domain/` — pure, framework-free modules: shared types; domain constants (statuses, state/zone/branch lookups, after-sales checklist); one timezone-correct date module; pricing calculation; the round-robin state-based agent assignment; and shared selectors (stale-leads detection, campaign de-duplication, rolling 12-month aggregation, role-based lead visibility).
  - `app/lib/firebase.ts` — single SDK initialization point. Must accept the Firestore/Auth connection as a parameter rather than reaching for a module-level singleton, so routes can be rendered against an injected instance in tests. This must be established in Phase 0; retrofitting it later touches every route.
- **State model**: per-screen filter, pagination, and expansion state — currently a single global mutable object — moves into typed, validated URL search params via the router. This is what makes views linkable and survives refresh.
- **CSS**: extracted from the existing inline `<style>` blocks into stylesheet files with class names kept intact, so markup ports close to 1:1 from the current template-string HTML. Componentizing the CSS itself is explicitly deferred past this migration.
- **Rendering**: all `innerHTML`/`document.write` construction (including the custom HTML-escaping helper the current app hand-rolls) is replaced by JSX, which escapes by default.
- **Auth**: Google OAuth popup sign-in only, matching today — no email/password is introduced. The login gate preserves current behavior exactly: bootstrap-admin self-provisioning and continuous re-promotion on login, pending/inactive account handling, and the request-access flow for unrecognized accounts.
- **Roles**: preserve the existing three-tier role model (superadmin / admin / agent) and the existing capability matrix (who can delete vs. restore vs. permanently purge leads, who can manage users/targets/state-assignment, agent-scoped vs. full lead visibility).
- **Dashboard**: port the dashboard that is actually live in production today, not the unshipped/dead redesign. Preserve the explicit product rule that spend/CPL/ROAS render as unavailable rather than estimated when no real spend records exist for the selected range.
- **Date handling**: introduce one explicit, consistent Malaysia-time convention across the whole app, replacing the current app's two inconsistent conventions (a UTC-offset trick used in one place, local-time getters used in another). The date-parsing logic must continue to accept every shape currently stored in Firestore (Firestore Timestamp objects, `{seconds}` objects, native `Date`, and `YYYY-MM-DD` strings) since existing documents contain all of them.
- **Data model**: no schema changes to `juara_leads`, `juara_users`, `juara_campaigns`, `juara_packages`, `juara_campaign_history`, `juara_agents`, or `juara_config` during this migration. Agent identity remains the display-name string used today (not a stable user ID) so that leads written by either app during the parallel-run period stay mutually compatible; this is a deliberate, temporary decision, not an oversight — a follow-up effort should migrate to stable IDs once the old app is retired.
- **Legacy app**: `public/index.html` is not edited at any point during this migration. Firebase Hosting keeps serving it unchanged for the full duration, so it remains deployable from the main branch throughout. The `apply_*.mjs` patch scripts used to build it are left in git history as-is (they don't apply to the new codebase); the still-useful standalone data-maintenance scripts are relocated into an organized `scripts/` directory.
- **Rollout structure**: six phases, each ending with a usable deployment —
  0. Scaffold: project setup, Firebase init with injectable connection, auth gate, role helpers, authenticated shell.
  1. Domain layer: all pure modules and the full `lib/db/` seam, no UI — this is what makes every later phase fast.
  2. Leads + Pipeline: the core daily-use screens, including the lead form, pricing, room/pax validation, and auto-assignment.
  3. Dashboard (the live version) + Team leaderboard.
  4. Campaigns (with dedup) + Packages + Monthly report (CSV/PDF export).
  5. Remaining screens: user/agent management with state assignment, settings and target configuration, profile self-edit, recycle bin, after-sales tracking, notifications.
  6. Cutover: per-screen parity sign-off, then a single deliberate switch of the primary URL to the new app, with the old app kept live at a fallback URL for a rollback window before being frozen.
- **Deliberately preserved warts** (porting as-is, not fixing, because fixing them mid-migration would break old/new compatibility during the parallel-run window): serial non-batched write loops (agent rename fan-out, recycle-bin emptying, duplicate-campaign cleanup); the unbounded activity-log array stored inside each lead document; the in-memory-only, refresh-losing notification list.

## Testing Decisions

- **One test seam, deliberately**: tests run against the Firebase Emulator Suite. A test seeds documents directly into the emulator, renders a route against that emulator connection, and asserts on the rendered/queried output. Nothing about Firestore, pricing, date parsing, agent assignment, or the selector logic is mocked — they're all exercised transitively through real routes, which is the only way to prove they're correctly wired together rather than merely correct in isolation. The current app has zero test seams of any kind; the point of choosing exactly one here (rather than also unit-testing the pure domain functions in isolation) is to keep the seam count at the minimum the skill's fewest-seams principle calls for, given that a domain-only failure would still surface clearly through a failing route-level assertion.
- **What a good test in this codebase looks like**: assert on external, user-visible behavior — what a route renders or what a Firestore write actually persisted — never on internal call sequences or implementation details of a given module.
- **Coverage targets, all exercised through the emulator/route seam**:
  - Lead CRUD and all seven status transitions.
  - Role-based lead visibility (an agent sees only their own leads; a manager/superadmin sees all).
  - Auto-assignment picking correctly from a state's covering agent pool, and falling back to the `ALL` pool when no state-specific coverage exists.
  - Pricing calculation across different room mixes, with and without the school-holiday surcharge.
  - Stale-lead detection at its exact day-boundary.
  - Campaign de-duplication/merging.
  - Dashboard totals across each date-range preset, including the spend/CPL/ROAS "unavailable when no real spend data" rule.
- **No prior art exists in this repo** — there are no existing tests of any kind to follow the pattern of; this test seam is the first one introduced.
- **Supporting verification that is not part of the automated test seam**: side-by-side parallel-run comparison against the live old app per screen before it's switched on for the team; confirming new-app writes match the old app's document shape field-for-field; a per-screen human parity sign-off gate before rollout to real users; clean typecheck/build and a green preview deployment per change.

## Out of Scope

- **All Firestore and Storage security rules work.** This includes, but is not limited to, three specific findings from the current codebase that remain unaddressed by this effort:
  - There is no `firestore.rules` or `storage.rules` file anywhere in the repository; whatever rules are live in the Firebase console were never committed to source control.
  - Any signed-in Google account can currently write its own role and status directly to its user document from the browser, with no server-side enforcement — meaning self-elevation to the highest privilege level is possible today.
  - A hardcoded account is auto-provisioned to the highest privilege level on login and is continuously re-promoted to it on every subsequent login, with no way to demote it through the app.
  - All six Firestore collections are currently subscribed to without any server-side query scoping, meaning every signed-in user's browser receives the entire dataset regardless of their role, with visibility restriction happening only in client-side rendering logic.
- **Migrating agent identity from a display-name string to a stable ID.** Explicitly deferred to after this migration's cutover is complete, to preserve write compatibility between old and new during the parallel-run window.
- **Any data migration or Firestore schema change.** All seven collections keep their current shape and field names.
- **Batching or restructuring the currently-serial, non-atomic write loops** (agent rename, recycle-bin emptying, duplicate-campaign cleanup).
- **Persisting notifications** beyond the current in-memory, refresh-losing behavior.
- **Reviving the dead v12 dashboard redesign.** This migration ports what's actually live today; whether to revisit the unshipped redesign is a separate, later product decision.
- **Restructuring or removing the base64-inlined image assets, the legacy `juara_agents` collection, or the `juara_config/assignments` document** — noted as candidates for later cleanup, not acted on here.
- **Componentizing or redesigning the CSS/visual design.** Ported close to as-is; a design pass is separate future work.
- **The Google Apps Script external lead-intake integration itself.** It lives outside this repository; this effort only needs to keep it functioning against whatever fields it currently targets, not redesign it.

## Further Notes

- The current app's git history is a single commit with no prior review trail, so there is no way to bisect past decisions — treat every behavior found in the file as the current source of truth, not as necessarily intentional.
- Two things need direct confirmation from stakeholders before or during Phase 0, since they weren't resolvable from the code alone: which of the thirteen existing screens are genuinely in active use (any that aren't are candidates to drop rather than port), and whether the Google Apps Script lead-intake integration mentioned above is actually deployed and in current use.
- A prioritized list of every issue found during the source-app survey that is intentionally *not* addressed by this migration — spanning security, data-model fragility, correctness/performance, and general codebase hygiene — has been preserved separately so it can be scoped as deliberate follow-up work rather than lost. The security items in that list are the highest-severity and should be picked up as an independent effort as soon as this migration frees up capacity.
