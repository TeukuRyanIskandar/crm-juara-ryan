export const ROLES = ['agent', 'admin', 'superadmin'] as const

export type Role = (typeof ROLES)[number]

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value)
}

export function isSuperadmin(role: Role): boolean {
  return role === 'superadmin'
}

export function isManager(role: Role): boolean {
  return role === 'admin' || role === 'superadmin'
}
