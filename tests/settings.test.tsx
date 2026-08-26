import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { CONFIG_COLLECTION } from '../app/lib/db/config'
import { USERS_COLLECTION } from '../app/lib/db/users'
import { buildAppsScript } from '../app/lib/domain/appsscript'
import {
  adminDb,
  createTestFirebaseConnection,
  disposeTestFirebaseConnection,
  resetEmulators,
  signInEmulatedUser,
} from './helpers/emulator'
import { renderApp } from './helpers/render-app'
import type { FirebaseConnection } from '../app/lib/firebase'

let connection: FirebaseConnection

beforeEach(async () => {
  await resetEmulators()
  connection = createTestFirebaseConnection()
})

afterEach(async () => {
  await disposeTestFirebaseConnection(connection)
})

async function seedUser(email: string, name: string, role: 'agent' | 'admin' | 'superadmin') {
  await adminDb.collection(USERS_COLLECTION).doc(email).set({ email, name, role, status: 'active' })
}

async function signIn(email: string, name: string, uid: string) {
  await signInEmulatedUser(connection, { uid, email, displayName: name })
}

async function getTargetsDoc() {
  return adminDb.collection(CONFIG_COLLECTION).doc('targets').get()
}

describe('settings screen', () => {
  it('a superadmin can set monthly targets, which persist via the db seam and feed the dashboard', async () => {
    await seedUser('super@example.com', 'Super Admin', 'superadmin')
    await signIn('super@example.com', 'Super Admin', 'uid-super')

    renderApp(connection, '/settings')
    await waitFor(() => expect(screen.getByTestId('settings-screen')).toBeInTheDocument())
    // The save button only renders once auth has resolved the user as a
    // superadmin (inputs are disabled until then), so waiting for it keeps
    // the subsequent change events from being silently dropped.
    await waitFor(() => expect(screen.getByTestId('settings-targets-save')).toBeInTheDocument())

    fireEvent.change(screen.getByLabelText('Sasaran pax'), { target: { value: '150' } })
    fireEvent.change(screen.getByLabelText('Sasaran leads'), { target: { value: '3000' } })
    fireEvent.change(screen.getByLabelText('Sasaran jualan (RM)'), { target: { value: '600000' } })
    fireEvent.change(screen.getByLabelText('Bajet iklan (RM)'), { target: { value: '15000' } })
    fireEvent.click(screen.getByTestId('settings-targets-save'))

    await waitFor(async () => {
      const snap = await getTargetsDoc()
      expect(snap.data()).toEqual({ pax: 150, leads: 3000, sales: 600000, spend: 15000 })
    })

    // The dashboard (ticket 12) reads these same targets; visiting it should
    // surface the saved pax target against the current month.
    renderApp(connection, '/')
    await waitFor(() => expect(screen.getByTestId('dashboard-screen')).toBeInTheDocument())
    await waitFor(() =>
      expect(screen.getByTestId('target-Pax')).toHaveTextContent('150'),
    )
  })

  it('a non-superadmin sees read-only target inputs and cannot save', async () => {
    await seedUser('admin@example.com', 'Admin One', 'admin')
    await adminDb.collection(CONFIG_COLLECTION).doc('targets').set({ pax: 88, leads: 1760, sales: 440000, spend: 8800 })
    await signIn('admin@example.com', 'Admin One', 'uid-admin')

    renderApp(connection, '/settings')
    await waitFor(() => expect(screen.getByTestId('settings-screen')).toBeInTheDocument())

    // The targets doc (pax: 88) is seeded before render, so once the
    // subscription has fired the input reflects it — proving the read-only
    // view is wired to the same seam the dashboard uses.
    const paxInput = (await screen.findByLabelText('Sasaran pax')) as HTMLInputElement
    await waitFor(() => expect(paxInput.value).toBe('88'))
    expect(paxInput.disabled).toBe(true)
    expect(screen.queryByTestId('settings-targets-save')).not.toBeInTheDocument()
  })

  it('renders the Apps Script snippet with the integration-confirmed fields and the live project id', async () => {
    await seedUser('super@example.com', 'Super Admin', 'superadmin')
    await adminDb.collection(CONFIG_COLLECTION).doc('assignments').set({ 'Umrah 9H7M': ['Izzati', 'Aina'] })
    await signIn('super@example.com', 'Super Admin', 'uid-script')

    renderApp(connection, '/settings')
    await waitFor(() => expect(screen.getByTestId('settings-appsscript-code')).toBeInTheDocument())

    // Wait for the package-assignments subscription to flow into the snippet
    // (it starts empty and populates once onSnapshot fires).
    const codeEl = screen.getByTestId('settings-appsscript-code')
    await waitFor(() => expect(codeEl.textContent ?? '').toContain('"Umrah 9H7M"'))
    const code = codeEl.textContent ?? ''

    // Fields the live integration targets on juara_leads (ticket 01).
    expect(code).toContain('name:d.name')
    expect(code).toContain('phone:d.phone')
    expect(code).toContain('negeri:d.negeri')
    expect(code).toContain('pakej:d.pakej')
    expect(code).toContain('pax:parseInt(d.pax)')
    expect(code).toContain('tarikh:d.tarikh')
    expect(code).toContain('campaign:d.campaign')
    expect(code).toContain('status:"New"')
    expect(code).toContain('value:0')

    // Package assignments from the legacy assignments doc feed the ASSIGN map.
    expect(code).toContain('var ASSIGN = {')
    expect(code).toContain('"Umrah 9H7M": ["Izzati", "Aina"]')

    // The snippet targets the real Firestore project (the legacy FB_PROJECT),
    // not the emulator's demo project.
    expect(code).toContain('akmal-crm-2026-c8a29')
    expect(code).not.toContain('demo-juara-crm-test')
  })

  it('the generated snippet matches the pure buildAppsScript output verbatim', async () => {
    await seedUser('super@example.com', 'Super Admin', 'superadmin')
    await adminDb.collection(CONFIG_COLLECTION).doc('assignments').set({ Premium: ['Nadrah'] })
    await signIn('super@example.com', 'Super Admin', 'uid-match')

    renderApp(connection, '/settings')
    await waitFor(() => expect(screen.getByTestId('settings-appsscript-code')).toBeInTheDocument())

    const codeEl = screen.getByTestId('settings-appsscript-code')
    await waitFor(() => expect(codeEl.textContent ?? '').toContain('"Premium"'))
    const code = (codeEl.textContent ?? '').trim()
    expect(code).toBe(buildAppsScript('akmal-crm-2026-c8a29', { Premium: ['Nadrah'] }))
  })

  it('the copy button writes the snippet to the clipboard', async () => {
    await seedUser('super@example.com', 'Super Admin', 'superadmin')
    await signIn('super@example.com', 'Super Admin', 'uid-copy')

    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })

    renderApp(connection, '/settings')
    await waitFor(() => expect(screen.getByTestId('settings-copy-script')).toBeInTheDocument())

    fireEvent.click(screen.getByTestId('settings-copy-script'))

    await waitFor(() => expect(writeText).toHaveBeenCalled())
    expect(writeText.mock.calls[0][0]).toContain('function doPost(e)')
    await waitFor(() => expect(screen.getByTestId('settings-toast')).toHaveTextContent(/disalin/))
  })

  it('falls back gracefully when no package assignments exist', async () => {
    await seedUser('super@example.com', 'Super Admin', 'superadmin')
    await signIn('super@example.com', 'Super Admin', 'uid-empty')

    renderApp(connection, '/settings')
    await waitFor(() => expect(screen.getByTestId('settings-appsscript-code')).toBeInTheDocument())

    const codeEl = screen.getByTestId('settings-appsscript-code')
    await waitFor(() => expect(codeEl.textContent ?? '').toContain('(belum ada assignment)'))
  })
})
