import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { render } from '@testing-library/react'
import { getRouter } from '../../app/router'
import type { FirebaseConnection } from '../../app/lib/firebase'

export function renderApp(connection: FirebaseConnection, initialPath = '/') {
  const router = getRouter({
    firebase: connection,
    history: createMemoryHistory({ initialEntries: [initialPath] }),
  })

  return { router, ...render(<RouterProvider router={router} />) }
}
