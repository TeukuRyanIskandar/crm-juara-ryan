import { toNumber } from './numeric'

export const ROOM_CODES = ['b4', 'b3', 'b2'] as const

export type RoomCode = (typeof ROOM_CODES)[number]

export function isRoomCode(value: unknown): value is RoomCode {
  return typeof value === 'string' && (ROOM_CODES as readonly string[]).includes(value)
}

export const SCHOOL_HOLIDAY_SURCHARGE_PER_PAX = 750

/** One row of a lead's `bilikDetail` field: how many pax are in a given room type. */
export interface RoomMixEntry {
  bilik: string
  pax: number
}

/**
 * The subset of a `juara_packages` document the pricing calculation reads.
 * Carries an index signature (matching `PackageRecord`'s own untyped shape)
 * so a real `db/packages.ts` record can be passed straight through without a
 * cast — see `visibility.ts`'s `OwnedLead` doc comment for why this matters:
 * an interface of only optional properties with no index signature is a
 * "weak type" TypeScript rejects unless the argument shares a property
 * *name*, which a plain `{ _id, ...fields }` record never does with
 * `price`/`bilik` alone.
 */
export interface PricingPackage {
  price?: unknown
  bilik?: unknown
  [field: string]: unknown
}

/**
 * Per-pax rate for one room type: the package's room-specific override when set,
 * falling back to its base price — a falsy override (0, '', missing) falls back too,
 * matching the legacy app's `bilikPrice` truthy check exactly, quirks included.
 * Adds the school-holiday surcharge on top when it applies.
 */
export function roomRate(pkg: PricingPackage | null | undefined, room: RoomCode, schoolHolidaySurcharge: boolean): number {
  const overrides = pkg?.bilik as Partial<Record<RoomCode, unknown>> | undefined
  const override = overrides?.[room]
  const base = override ? toNumber(override) : toNumber(pkg?.price)
  return base + (schoolHolidaySurcharge ? SCHOOL_HOLIDAY_SURCHARGE_PER_PAX : 0)
}

/**
 * Total package price for a lead's room mix, matching the legacy lead form's
 * `autoVal()` once the mix is fully allocated — the only state a saved lead can be
 * in, since `saveLead` rejects any mismatch between allocated and total pax before
 * writing. Entries with an unrecognized room code are ignored, matching the legacy
 * form's own defensiveness when loading a lead's `bilikDetail` back in.
 */
export function calculatePackagePrice(
  pkg: PricingPackage | null | undefined,
  roomMix: readonly RoomMixEntry[],
  schoolHolidaySurcharge: boolean,
): number {
  return roomMix.reduce((total, entry) => {
    if (!isRoomCode(entry.bilik)) return total
    return total + roomRate(pkg, entry.bilik, schoolHolidaySurcharge) * Math.max(0, entry.pax)
  }, 0)
}
