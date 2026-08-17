# Ticket runner

Invoked via `/next-ticket [feature-slug]`. Automates the implement → checkpoint → next-ticket loop over `.scratch/<feature-slug>/issues/`, so a ticket queue can be worked through without manually running `/implement`, checking the result, and clearing context before each one.

Default feature slug: `tanstack-start-migration`.

## Procedure

1. **Pick the next ticket.** Scan `.scratch/<feature-slug>/issues/` in numeric order. The next ticket is the lowest-numbered file with at least one unchecked `- [ ]` acceptance criterion, where every ticket named in its `Blocked by:` line is itself fully checked. If none qualifies — everything is done, or everything remaining is blocked — report that and stop.

2. **Implement it in a fresh subagent.** Spawn one `general-purpose` agent — not a fork, it must start with zero shared context, the closest equivalent to a manual `/clear` between tickets. Give it a self-contained prompt that:
   - names the ticket file to read
   - tells it to read this repo's `CLAUDE.md` and the docs it points to (`docs/agents/issue-tracker.md` for tracker conventions including the implementation-notes standard, `docs/agents/triage-labels.md`, `docs/agents/domain.md`)
   - tells it to implement per the `implement` skill's shape: TDD at pre-agreed seams where applicable, `npm run typecheck` and the relevant `vitest` file(s) as it goes, the full suite once at the end (`npm test` — runs against the Firebase emulator, per `spec.md`'s single-test-seam decision), then a `/code-review` pass
   - tells it to check off the ticket's acceptance criteria, append an `## Implementation notes` block per `docs/agents/issue-tracker.md`, and commit to the current branch — never push

3. **Report.** Summarize the subagent's result for the user: what changed, test outcome, `/code-review` findings and how they were resolved, the commit.

4. **Checkpoint.** Ask the user: start the next ticket, or hold off. "Hold off" ends the loop — nothing further happens. "Start next" repeats from step 1 immediately, in the same turn.

## Why a subagent instead of a literal context clear

No tool lets a running turn clear its own conversation — `/clear` is a CLI-level action, not something callable mid-turn. A fresh `general-purpose` agent call is the practical equivalent: no shared context, so each ticket's implementation pass starts unbiased by the previous ticket's conversation, same as it would after a manual clear.
