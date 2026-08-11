/**
 * Normalizes a Malaysian phone number to its `60`-prefixed digits-only form —
 * ported from the legacy app's `normalizePhoneMY` (`public/index.html:1423`).
 * Shared by the login request-access form and the lead form, both of which
 * gate submission on the normalized length.
 */
export function normalizePhoneMY(raw: string): string {
  const digits = raw.replace(/\D/g, '')
  if (!digits) return ''
  if (digits.startsWith('60')) return digits
  if (digits.startsWith('0')) return '60' + digits.slice(1)
  return '60' + digits
}
