/** The `juara_config/state_assignments` document: agent name -> states they cover, or `['ALL']` for every state. */
export type StateAssignments = Record<string, unknown>

/**
 * The subset of a `juara_leads` document this module reads to count existing
 * round-robin assignments. Carries an index signature (matching `LeadRecord`'s
 * own untyped shape) so a real `db/leads.ts` record can be passed straight
 * through without a cast — see `visibility.ts`'s `OwnedLead` doc comment for
 * why this matters: an interface of only optional properties with no index
 * signature is a "weak type" TypeScript rejects unless the argument shares a
 * property *name*, which a plain `{ _id, ...fields }` record never does with
 * `negeri`/`agent` alone.
 */
export interface AssignableLead {
  negeri?: unknown
  agent?: unknown
  [field: string]: unknown
}

export const ALL_STATES_COVERAGE = 'ALL'

/** States `name` is assigned to, or `[]` if unassigned — matches the legacy app's `agentStates`. */
export function agentStates(assignments: StateAssignments | null, name: string): string[] {
  const value = assignments?.[name]
  return Array.isArray(value) ? value.filter((state): state is string => typeof state === 'string') : []
}

/** Whether `name` covers `state`, either specifically or via the `ALL` pool. */
export function agentCoversState(assignments: StateAssignments | null, name: string, state: string): boolean {
  const states = agentStates(assignments, name)
  return states.includes(ALL_STATES_COVERAGE) || states.includes(state)
}

/**
 * Next agent in the round-robin for `state`, matching the legacy app's `nextAgentForState`
 * (`public/index.html:1665-1674`). `agentNames` should be the same active-agent list the
 * legacy app builds (sorted, de-duplicated) — this module has no opinion on where that list
 * comes from. `assignments` accepts `null` directly (rather than pushing a default onto call
 * sites) since that's what 04's `subscribeToStateAssignments` yields before the config
 * document exists.
 *
 * The pool is every agent covering `state` specifically or via `ALL` — which is also the
 * fallback the legacy app names separately ("fall back to the `ALL` pool when no
 * state-specific coverage exists"): when nobody covers `state` by name, only `ALL`-coverers
 * remain, with no second filter needed to arrive there.
 *
 * Rotation has no separate counter to persist: like the legacy app, it re-derives its
 * position each call by counting how many of the state's existing leads already went to
 * an agent in the (alphabetically sorted) pool, then picks `count % pool.length` — so
 * repeated calls round-robin as long as each assignment is written back to the leads
 * collection before the next call runs.
 */
export function nextAgentForState(
  agentNames: readonly string[],
  assignments: StateAssignments | null,
  state: string,
  leads: readonly AssignableLead[],
): string {
  const pool = agentNames.filter((name) => agentCoversState(assignments, name, state))
  if (!pool.length) return ''

  pool.sort()
  const count = leads.filter((lead) => lead.negeri === state && typeof lead.agent === 'string' && pool.includes(lead.agent)).length
  return pool[count % pool.length]
}
