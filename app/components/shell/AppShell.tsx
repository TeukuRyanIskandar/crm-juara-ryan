import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import type { AppUser } from '../../lib/auth/auth-context'
import { titleCaseName } from '../../lib/domain/agents'

const ROLE_LABELS: Record<AppUser['role'], string> = {
  superadmin: 'Super Admin',
  admin: 'Admin',
  agent: 'Agent',
}

export function AppShell({
  user,
  onSignOut,
  children,
}: {
  user: AppUser
  onSignOut: () => void
  children: ReactNode
}) {
  return (
    <div className="shell" data-testid="app-shell">
      <aside className="shell-sidebar" data-testid="shell-sidebar">
        <div className="shell-brand">Juara Travel CRM</div>
        <nav className="shell-nav" aria-label="Main navigation">
          <Link
            to="/"
            search={{}}
            className="shell-nav-link"
            activeProps={{ className: 'shell-nav-link active' }}
          >
            Dashboard
          </Link>
          <Link
            to="/leads"
            search={{}}
            className="shell-nav-link"
            activeProps={{ className: 'shell-nav-link active' }}
          >
            Semua Leads
          </Link>
          <Link to="/pipeline" className="shell-nav-link" activeProps={{ className: 'shell-nav-link active' }}>
            Sales Pipeline
          </Link>
          <Link to="/team" search={{}} className="shell-nav-link" activeProps={{ className: 'shell-nav-link active' }}>
            Prestasi Pasukan
          </Link>
          <Link to="/campaigns" search={{}} className="shell-nav-link" activeProps={{ className: 'shell-nav-link active' }}>
            Kempen Iklan
          </Link>
          <Link to="/packages" search={{}} className="shell-nav-link" activeProps={{ className: 'shell-nav-link active' }}>
            Katalog Pakej
          </Link>
          <Link to="/laporan" search={{}} className="shell-nav-link" activeProps={{ className: 'shell-nav-link active' }}>
            Laporan Bulanan
          </Link>
          <Link to="/agent" search={{}} className="shell-nav-link" activeProps={{ className: 'shell-nav-link active' }}>
            Urusan Agent
          </Link>
          <Link to="/profile" className="shell-nav-link" activeProps={{ className: 'shell-nav-link active' }}>
            Profil Saya
          </Link>
          <Link to="/settings" className="shell-nav-link" activeProps={{ className: 'shell-nav-link active' }}>
            Settings
          </Link>
          <span className="shell-nav-placeholder">More screens land here as they're ported.</span>
        </nav>
      </aside>

      <div className="shell-main">
        <header className="shell-header" data-testid="shell-header">
          <div className="shell-header-notifications" data-testid="notification-area" aria-label="Notifications">
            <span className="shell-bell" aria-hidden="true">
              🔔
            </span>
            <span className="shell-notification-count">0</span>
          </div>

          <div className="shell-header-user">
            <div className="shell-user-name" data-testid="shell-user-name">{titleCaseName(user.name)}</div>
            <div className="shell-user-role">{ROLE_LABELS[user.role]}</div>
            <button type="button" className="shell-signout" onClick={onSignOut}>
              Log out
            </button>
          </div>
        </header>

        <main className="shell-content">{children}</main>
      </div>
    </div>
  )
}
