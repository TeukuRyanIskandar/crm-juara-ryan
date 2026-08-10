import { createFileRoute } from '@tanstack/react-router'
import { useAuth } from '../../lib/auth/auth-context'

export const Route = createFileRoute('/_authenticated/')({ component: Home })

function Home() {
  const auth = useAuth()
  if (auth.status !== 'authenticated') return null

  return (
    <div>
      <h1>Welcome, {auth.user.name}</h1>
      <p>Screens land here as each one is ported from the legacy app.</p>
    </div>
  )
}
