import { createRouter as createTanStackRouter, type RouterHistory } from '@tanstack/react-router'
import { routeTree } from './routeTree.gen'
import { createFirebaseConnection, type FirebaseConnection } from './lib/firebase'
import { firebaseConfig } from './lib/firebase-config'

export interface RouterContext {
  firebase: FirebaseConnection
}

export function getRouter(overrides: { firebase?: FirebaseConnection; history?: RouterHistory } = {}) {
  const firebase = overrides.firebase ?? createFirebaseConnection(firebaseConfig)

  const router = createTanStackRouter({
    routeTree,
    context: { firebase } satisfies RouterContext,
    ...(overrides.history ? { history: overrides.history } : {}),
    scrollRestoration: true,
    defaultPreload: 'intent',
    defaultPreloadStaleTime: 0,
  })

  return router
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>
  }
}
