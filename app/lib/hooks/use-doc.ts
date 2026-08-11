import { useEffect, useState } from 'react'
import type { Firestore, Unsubscribe } from 'firebase/firestore'

/** The single-document sibling of `useCollection`, for the `db/` seam's `subscribeToX(db, onChange)` doc subscriptions. */
export function useDoc<T>(
  db: Firestore,
  subscribe: (db: Firestore, onChange: (value: T | null) => void) => Unsubscribe,
): T | null {
  const [value, setValue] = useState<T | null>(null)

  useEffect(() => subscribe(db, setValue), [db, subscribe])

  return value
}
