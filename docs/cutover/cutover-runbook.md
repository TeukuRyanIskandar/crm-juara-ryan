# Cutover runbook: single primary-URL switch

This runbook is the gate for ticket 26's third and fourth acceptance
criteria:

- _"The primary URL switch happens as a single deliberate step, not a
  per-route/gradual toggle."_
- _"The old app remains reachable at a fallback URL for an agreed rollback
  window before being frozen."_

It is a **human deployment action** — an agent cannot perform it. This
document is the procedure a human follows to cut over, with the pre-flight
checks and rollback steps.

## Golden rule

**The switch is ONE single deliberate step, not a per-route or gradual
toggle.** Spec user story 20: "I want a single, explicit final cutover step
(not a per-route toggle), so that the moment of switchover is a deliberate,
reversible decision rather than an ambiguous gradual drift." Do not flip
routes incrementally. Do not A/B-route. The primary URL points at the legacy
app until the moment of cutover; after cutover it points at the new app, and
the legacy app stays at a fallback URL.

## Deployment mechanism

> **TODO (human to confirm):** the concrete deploy mechanism for the new app
> is not pinned in this repo. The spec flags it as an open item — spec.md:55:
> *"Hosting: Vercel (best-supported TanStack Start deployment target; assumed,
> flagged as an open item to confirm — Firebase App Hosting is the fallback
> if staying on a single vendor outweighs framework-support maturity)."* There
> is no `vercel.json` or App Hosting config in the repo to confirm either way.
>
> The **legacy app's** mechanism is concrete: Firebase Hosting
> (`firebase.json` `hosting` block, `.firebaserc` target `main` → site
> `juara-travel-crm`, project `akmal-crm-2026-c8a29`), served from the `public/`
> directory.
>
> Before the cutover, the human must confirm where the new app (TanStack Start
> / Vite, `npm run build` → `vite build`) will be hosted (Vercel vs Firebase
> App Hosting vs another target) and fill in the concrete `firebase deploy` /
> `vercel deploy` / equivalent command below.

Primary URL today: **legacy app on Firebase Hosting** (site
`juara-travel-crm`, project `akmal-crm-2026-c8a29`).

After cutover: primary URL → **new app** at
`<TODO: confirm new-app hosting target URL>`.
Legacy app stays reachable at **fallback URL** `<TODO: confirm fallback
Firebase Hosting URL>` for the rollback window.

## Pre-flight checklist (all four must be green before flipping)

- [ ] **(1) Parity sign-off complete** — every box in
      `docs/cutover/parity-sign-off.md` is checked and signed (criterion 1).
- [ ] **(2) Write-shape audit complete** — every box in
      `docs/cutover/write-shape-audit.md` is checked and signed (criterion 2).
- [ ] **(3) Full test suite green** — `npm test` (Firebase emulator, the
      single test seam per spec.md:84) passes. Note any pre-existing flake
      (the round-robin auto-assignment test-ordering flake, ticket 23 notes)
      but treat a re-run-green flake as non-blocking.
- [ ] **(4) `public/index.html` untouched verified** — see
      `docs/cutover/legacy-untouched.md` for the git verification that the
      legacy file is byte-identical to the initial commit `41df218`
      (criterion 5).
- [ ] Typecheck clean — `npm run typecheck`.
- [ ] A preview deployment of the new app has been eyeballed against the live
      legacy app one final time on the same live Firestore project.

## Cutover step (single deliberate step)

1. Confirm every pre-flight box above is checked.
2. Confirm the rollback window is agreed (below) and a rollback owner is named.
3. In **one** deployment action (not staged per route), point the primary URL
   at the new app:
   - `<TODO: concrete command — e.g. `vercel --prod` for the new-app project,
     or the DNS/redirect change that flips the primary hostname, or the
     Firebase Hosting `firebase deploy` if the new app is hosted there>`>.
4. Immediately verify: load the primary URL in a fresh browser, confirm it
   serves the new app (e.g. the `/` dashboard route, the new-app nav shell).
5. Confirm the legacy app is still reachable at the fallback URL.
6. Announce cutover complete + record the timestamp and the deployer's name.

## Rollback window

**Agreed rollback window:** ________ days (e.g. 7 / 14), agreed by:
________ (stakeholder), on ________.

**Rollback owner:** ________.

During this window the legacy app stays live and deployable at the fallback
URL and `public/index.html` continues to be **untouched** (spec user story 18:
the old app remains fully deployable and untouched throughout the migration).
Do not edit, patch, or redeploy the legacy app during the window unless
rolling back.

## Rollback procedure

If a regression is found after cutover that cannot be fixed forward within
the agreed window:

1. The rollback owner flips the primary URL **back** to the legacy Firebase
   Hosting app in one step:
   - `<TODO: concrete rollback command — the inverse of the cutover step
     above>`>.
2. Verify the primary URL serves the legacy app again.
3. Confirm the new app is still reachable at its (now non-primary) URL for
   diagnosis.
4. Record the rollback timestamp, the reason, and the regression's root cause.
5. The new app stays non-primary until the regression is fixed, re-tested
   (full suite green + parity re-verified on the affected screen), and the
   cutover step is repeated.

## Freeze

After the rollback window expires with no rollback, the legacy app is
**frozen**: the fallback URL can be decommissioned and `public/index.html`
retired from active serving. A separate follow-up effort should pick up the
items in `docs/deferred-issues.md` (ticket 25) — especially the security
items (S1–S5), which are the highest-severity deferred work and were held
back precisely so they didn't complicate this migration (spec.md:23, 99–102,
`docs/deferred-issues.md`).

## References

- `docs/cutover/parity-sign-off.md` — criterion 1 gate.
- `docs/cutover/write-shape-audit.md` — criterion 2 gate.
- `docs/cutover/legacy-untouched.md` — criterion 5 gate (agent-verified).
- `.scratch/tanstack-start-migration/spec.md` — the migration spec
  (rollout structure phase 6, user stories 18–20, Out of Scope).
- `.scratch/tanstack-start-migration/issues/26-cutover.md` — this ticket.
- `docs/deferred-issues.md` — ticket 25's deferred-issues writeup
  (post-cutover follow-up work).
