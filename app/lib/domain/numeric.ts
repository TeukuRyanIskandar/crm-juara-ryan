/** Coerces an untyped Firestore numeric-like field to a number, defaulting to 0 for anything unparseable. */
export function toNumber(value: unknown): number {
  return parseFloat(String(value)) || 0
}
