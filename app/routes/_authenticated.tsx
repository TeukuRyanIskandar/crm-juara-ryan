import { createFileRoute, Outlet, useNavigate } from '@tanstack/react-router'
import { useEffect } from 'react'
import { useAuth } from '../lib/auth/auth-context'
import { AppShell } from '../components/shell/AppShell'

export const Route = createFileRoute('/_authenticated')({ component: AuthenticatedLayout })

function AuthenticatedLayout() {
  const auth = useAuth()
  const navigate = useNavigate()

  useEffect(() => {
    if (auth.status !== 'authenticated' && auth.status !== 'loading') {
      navigate({ to: '/login', replace: true })
    }
  }, [auth.status, navigate])

  if (auth.status === 'loading') {
    return <div className="shell-loading">Loading…</div>
  }

  if (auth.status !== 'authenticated') return null

  return (
    <AppShell user={auth.user} onSignOut={() => auth.signOut()}>
      <Outlet />
    </AppShell>
  )
}
