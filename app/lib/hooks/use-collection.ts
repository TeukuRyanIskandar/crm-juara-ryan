import { useEffect, useState } from 'react'
import type { Firestore, Unsubscribe } from 'firebase/firestore'

/**
 * Subscribes a component to a `db/` seam collection for its lifetime — the
 * shared shape every `subscribeToX(db, onChange)` function in `lib/db/`
 * follows. Keeping this in one hook means every list screen wires up a live
 * subscription the same way instead of hand-rolling `useEffect`/`useState`
 * per screen.
 */
export function useCollection<T>(
  db: Firestore,
  subscribe: (db: Firestore, onChange: (items: T[]) => void) => Unsubscribe,
): T[] {
  const [items, setItems] = useState<T[]>([])

  useEffect(() => subscribe(db, setItems), [db, subscribe])

  return items
}
