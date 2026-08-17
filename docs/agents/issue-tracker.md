# Issue tracker: Local Markdown

Issues and specs for this repo live as markdown files in `.scratch/`.

## Conventions

- One feature per directory: `.scratch/<feature-slug>/`
- The spec is `.scratch/<feature-slug>/spec.md`
- Implementation issues are one file per ticket at `.scratch/<feature-slug>/issues/<NN>-<slug>.md`, numbered from `01` — never a single combined tickets file
- Triage state is recorded as a `Status:` line near the top of each issue file (see `triage-labels.md` for the role strings)
- Comments and conversation history append to the bottom of the file under a `## Comments` heading
- When a ticket's implementation lands, its `## Comments` gets an implementation-notes block — see `## Implementation notes` below

## Implementation notes

Every ticket that lands code appends an `**Implementation notes (YYYY-MM-DD):**` block to `## Comments`, in the same commit as the implementation — the last step, after acceptance criteria are checked and any `/code-review` findings are resolved. `Status:` stays a pure triage label (see `triage-labels.md`) and is not used to signal completion; a checked-off ticket with a notes block *is* the completion signal.

The block has four parts:

1. **What was built** — new routes/modules/components named by path, and what legacy code it ports from with `public/index.html:LINE` references. Example: `05-pricing-calculation-module.md`.
2. **Decisions worth flagging**, one bullet each — the kinds that recur:
   - a deviation from legacy, and why (`02-scaffold-auth-gate-shell.md`'s role-defaulting guard)
   - a legacy quirk preserved on purpose rather than silently corrected (`05-pricing-calculation-module.md`'s truthy-not-nullish `bilik` override check)
   - work deliberately scoped out, and which ticket inherits it (`10-lead-edit-form.md`'s un-ported pencil edit icon)
   - a consequence for a later ticket, addressed to it by number (`02-scaffold-auth-gate-shell.md`'s note to 18/19 about pending docs missing `cawangan`)
3. **Tests** — file, count, what each covers. If a ticket ships no isolated test per `spec.md`'s single-test-seam decision, say so and how it was verified instead (`05-pricing-calculation-module.md`'s manual cross-check).
4. **`/code-review`** — effort level and axes run, what it flagged and how it was resolved, or that it found nothing (`10-lead-edit-form.md`'s spec axis).

Tickets 01 and 08 predate this convention and have no notes block — that's history, not a gap to backfill.

## When a skill says "publish to the issue tracker"

Create a new file under `.scratch/<feature-slug>/` (creating the directory if needed).

## When a skill says "fetch the relevant ticket"

Read the file at the referenced path. The user will normally pass the path or the issue number directly.

## Wayfinding operations

Used by `/wayfinder`. The **map** is a file with one **child** file per ticket.

- **Map**: `.scratch/<effort>/map.md` — the Notes / Decisions-so-far / Fog body.
- **Child ticket**: `.scratch/<effort>/issues/NN-<slug>.md`, numbered from `01`, with the question in the body. A `Type:` line records the ticket type (`research`/`prototype`/`grilling`/`task`); a `Status:` line records `claimed`/`resolved`.
- **Blocking**: a `Blocked by: NN, NN` line near the top. A ticket is unblocked when every file it lists is `resolved`.
- **Frontier**: scan `.scratch/<effort>/issues/` for files that are open, unblocked, and unclaimed; first by number wins.
- **Claim**: set `Status: claimed` and save before any work.
- **Resolve**: append the answer under an `## Answer` heading, set `Status: resolved`, then append a context pointer (gist + link) to the map's Decisions-so-far in `map.md`.
