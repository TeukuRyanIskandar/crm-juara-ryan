import { ROOM_CODES, type RoomCode, type RoomMixEntry } from './pricing'

/** A lead form's in-progress room allocation, keyed by room type. */
export type RoomMix = Record<RoomCode, number>

export function emptyRoomMix(): RoomMix {
  return { b4: 0, b3: 0, b2: 0 }
}

/** Every pax allocated to a room type, matching the legacy form's `roomAllocated`. */
export function totalRoomMixPax(mix: RoomMix): number {
  return ROOM_CODES.reduce((sum, code) => sum + mix[code], 0)
}

/** A room mix with every pax placed in the ber-4 room — the legacy form's default for a lead with no saved allocation. */
export function allocateAllToB4(totalPax: number): RoomMix {
  return { ...emptyRoomMix(), b4: Math.max(0, totalPax) }
}

/** Converts a room mix to a lead's persisted `bilikDetail` shape, matching the legacy form's `getBilikDetail`. */
export function roomMixToBilikDetail(mix: RoomMix): RoomMixEntry[] {
  return ROOM_CODES.filter((code) => mix[code] > 0).map((code) => ({ bilik: code, pax: mix[code] }))
}

/**
 * Adjusts a room mix in response to a change in the lead's total pax count —
 * ported from the legacy form's `syncPaxTotal` (`public/index.html:3220-3230`).
 * If the mix was fully allocated before the change, the delta is applied to
 * the ber-4 room. Otherwise, if no pax are in the smaller room types, the
 * ber-4 room is reset to the new total; any other partial allocation is left
 * alone for the user to reconcile by hand, same as today.
 */
export function adjustRoomMixForNewTotal(mix: RoomMix, previousTotal: number, newTotal: number): RoomMix {
  const allocated = totalRoomMixPax(mix)
  if (allocated === previousTotal) {
    return { ...mix, b4: Math.max(0, mix.b4 + (newTotal - previousTotal)) }
  }
  if (mix.b3 === 0 && mix.b2 === 0) {
    return { ...mix, b4: Math.max(0, newTotal) }
  }
  return mix
}

/** Whether every pax is allocated to a room — the same check `saveLead` makes before writing (`public/index.html:3325`). */
export function isRoomMixFullyAllocated(mix: RoomMix, totalPax: number): boolean {
  return totalRoomMixPax(mix) === totalPax
}
