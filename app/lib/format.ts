/** Renders a numeric-like value as Malaysian Ringgit, or an em-dash for anything falsy/unparseable. Shared by the leads list and pipeline board. */
export function formatRM(value: unknown): string {
  const n = typeof value === 'number' ? value : parseFloat(String(value))
  if (!n) return '—'
  return new Intl.NumberFormat('en-MY', { style: 'currency', currency: 'MYR', maximumFractionDigits: 0 }).format(n)
}

/** Renders a date-like string/number as `en-GB` medium date, or an em-dash for anything unparseable. Shared by the leads list and pipeline board. */
export function formatDate(value: unknown): string {
  if (typeof value !== 'string' && typeof value !== 'number') return '—'
  const d = new Date(value)
  if (isNaN(d.getTime())) return '—'
  return new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium' }).format(d)
}
