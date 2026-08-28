/**
 * The subset of a `juara_users` document the active-agent list reads.
 * Carries an index signature (matching `UserRecord`'s own untyped shape) so a
 * real `db/users.ts` record can be passed straight through without a cast —
 * see `visibility.ts`'s `OwnedLead` doc comment for why this matters.
 */
export interface ActiveUserLike {
  name?: unknown
  status?: unknown
  [field: string]: unknown
}

/** The subset of a legacy `juara_agents` document the active-agent list's fallback reads. */
export interface LegacyAgentLike {
  name?: unknown
  [field: string]: unknown
}

/**
 * Format an agent/user display name for presentation in Title Case
 * (e.g. `"AHMAD BIN ALI"` / `"ahmad bin ali"` → `"Ahmad Bin Ali"`), ported
 * verbatim from the legacy app's `titleCaseName` (`public/index.html:1615`).
 *
 * This is a display-time formatter only — it never mutates stored data, so it
 * preserves the migration's decision to keep agent identity as the raw
 * display-name string written by either app during the parallel-run window.
 * Uses the Unicode-aware `\p{L}` word-boundary so multi-word Malay names are
 * cased correctly.
 */
export function titleCaseName(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/\b\p{L}/gu, (char) => char.toUpperCase())
}

/**
 * Every active agent's display name, deduplicated and sorted — ported from
 * the legacy app's `rebuildAgentList` (`public/index.html:1525-1535`). Falls
 * back to the legacy `juara_agents` collection only when no active
 * `juara_users` exist, matching the legacy app's own fallback (relevant
 * mainly before any user has been migrated into `juara_users`).
 */
export function activeAgentNames(
  users: readonly ActiveUserLike[],
  legacyAgents: readonly LegacyAgentLike[] = [],
): string[] {
  const seen = new Set<string>()
  const names: string[] = []

  for (const user of users) {
    if (user.status !== 'active') continue
    const name = typeof user.name === 'string' ? user.name.trim() : ''
    if (!name || seen.has(name)) continue
    seen.add(name)
    names.push(name)
  }

  if (names.length === 0) {
    for (const agent of legacyAgents) {
      const name = typeof agent.name === 'string' ? agent.name : ''
      if (!name || seen.has(name)) continue
      seen.add(name)
      names.push(name)
    }
  }

  return names.sort((a, b) => a.localeCompare(b))
}
