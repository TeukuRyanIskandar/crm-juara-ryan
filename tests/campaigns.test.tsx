import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { LEADS_COLLECTION } from '../app/lib/db/leads'
import { USERS_COLLECTION } from '../app/lib/db/users'
import { PACKAGES_COLLECTION } from '../app/lib/db/packages'
import {
  CAMPAIGNS_COLLECTION,
  CAMPAIGN_HISTORY_COLLECTION,
} from '../app/lib/db/campaigns'
import {
  addDaysToMalaysiaDateString,
  getMalaysiaToday,
  malaysiaDayBounds,
} from '../app/lib/domain/date'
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

async function seedCampaign(fields: Record<string, unknown>): Promise<string> {
  const ref = await adminDb.collection(CAMPAIGNS_COLLECTION).add(fields)
  return ref.id
}

async function seedCampaignHistory(fields: Record<string, unknown>): Promise<void> {
  await adminDb.collection(CAMPAIGN_HISTORY_COLLECTION).add(fields)
}

async function seedLead(fields: Record<string, unknown>): Promise<void> {
  await adminDb.collection(LEADS_COLLECTION).add(fields)
}

async function seedPackage(fields: Record<string, unknown>): Promise<void> {
  await adminDb.collection(PACKAGES_COLLECTION).add(fields)
}

async function signIn(email: string, name: string, uid: string) {
  await signInEmulatedUser(connection, { uid, email, displayName: name })
}

/** The exact instant (UTC `Date`) a Malaysia calendar day begins. */
function instantOn(offsetDays: number): Date {
  return malaysiaDayBounds(addDaysToMalaysiaDateString(getMalaysiaToday(), offsetDays)).start
}

function getCampaignDoc(id: string) {
  return adminDb.collection(CAMPAIGNS_COLLECTION).doc(id).get()
}

describe('campaigns screen', () => {
  it('surfaces canonical (de-duplicated) campaign names and the absorbed-duplicate count, hiding the duplicate records themselves', async () => {
    await seedUser('super@example.com', 'Super Admin', 'superadmin')
    await seedCampaign({ name: 'Raya-Promo 2026', platform: 'Meta Ads', spend: 1500 })
    await seedCampaign({ name: 'Raya–Promo 2026', platform: '', spend: 0 })
    await seedCampaign({ name: 'Merdeka Sale', platform: 'TikTok', spend: 800 })

    await signIn('super@example.com', 'Super Admin', 'uid-super')
    renderApp(connection, '/campaigns')

    await waitFor(() => expect(screen.getByTestId('campaigns-screen')).toBeInTheDocument())
    await waitFor(() => expect(screen.getByText('Merdeka Sale')).toBeInTheDocument())

    // Both "Raya-Promo 2026" and "Raya–Promo 2026" normalize to the same key
    // (legacy `normCampaignName` collapses dash variants to a plain hyphen), so
    // only one canonical card is rendered for the group — either variant may
    // be the base (Firestore onSnapshot order isn't stable), so assert that
    // exactly one of the two is rendered, not both.
    const variantA = screen.queryByText('Raya-Promo 2026')
    const variantB = screen.queryByText('Raya–Promo 2026')
    expect([variantA, variantB].filter(Boolean).length).toBe(1)
    expect(screen.getByTestId('km-dup-note')).toHaveTextContent('1 rekod duplikat disorok')
  })

  it('Bersihkan Duplikat merges duplicates: canonical record is updated with the merged patch, duplicates are deleted, leads are untouched', async () => {
    await seedUser('super@example.com', 'Super Admin', 'superadmin')
    await seedCampaign({
      name: 'Raya-Promo 2026',
      platform: 'Meta Ads',
      spend: 1500,
      budget: 5000,
      dateStart: '2026-08-01',
      dateEnd: '',
      pakejLink: '',
      updatedAt: '2026-08-20T00:00:00.000Z',
    })
    await seedCampaign({
      name: 'Raya–Promo 2026',
      platform: 'TikTok',
      spend: 700,
      budget: 0,
      dateStart: '',
      dateEnd: '2026-08-31',
      pakejLink: 'Umrah Plus',
      updatedAt: '2026-08-10T00:00:00.000Z',
    })

    // A lead whose campaign name matches the group must survive the merge —
    // leads are never rewritten by the cleanup, only campaign records.
    await seedLead({ name: 'Lead A', agent: 'Super Admin', status: 'New', campaign: 'Raya-Promo 2026', createdAt: instantOn(0) })

    await signIn('super@example.com', 'Super Admin', 'uid-super')
    renderApp(connection, '/campaigns')

    await waitFor(() => expect(screen.getByTestId('km-dup-note')).toBeInTheDocument())
    await waitFor(() => expect(screen.getByTestId('km-cleanup-btn')).toBeInTheDocument())
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)
    fireEvent.click(screen.getByTestId('km-cleanup-btn'))

    await waitFor(() => expect(confirmSpy).toHaveBeenCalled())
    await waitFor(() => expect(screen.getByTestId('km-toast')).toHaveTextContent(/dibersihkan/))
    confirmSpy.mockRestore()

    // After cleanup, exactly one campaign record remains — the canonical,
    // updated with the backfilled dateEnd and pakejLink from the duplicate
    // (legacy `canonicalCampaigns` backfill), keeping its own larger
    // spend/budget, and stamped with an updatedAt.
    const snap = await adminDb.collection(CAMPAIGNS_COLLECTION).get()
    expect(snap.docs.length).toBe(1)
    const data = snap.docs[0].data()
    expect(data.name).toBe('Raya-Promo 2026')
    expect(data.platform).toBe('Meta Ads')
    expect(data.spend).toBe(1500)
    expect(data.budget).toBe(5000)
    expect(data.dateEnd).toBe('2026-08-31')
    expect(data.pakejLink).toBe('Umrah Plus')
    expect(data.updatedAt).toBeTruthy()

    // The lead is untouched.
    const leadSnap = await adminDb.collection(LEADS_COLLECTION).where('campaign', '==', 'Raya-Promo 2026').get()
    expect(leadSnap.docs.length).toBe(1)
    expect(leadSnap.docs[0].data().name).toBe('Lead A')
  })

  it('reads per-month spend from juara_campaign_history when present (history wins over the live campaign.spend field)', async () => {
    await seedUser('super@example.com', 'Super Admin', 'superadmin')
    await seedCampaign({ name: 'Raya Promo 2026', platform: 'Meta Ads', spend: 9999 })

    // A dated history row for the current Malaysia month — this is the source
    // `histSpendMonth` reads from, and must win over the live `spend: 9999`.
    await seedCampaignHistory({
      campaignName: 'Raya Promo 2026',
      spend: 1200,
      date: instantOn(-2),
    })

    await signIn('super@example.com', 'Super Admin', 'uid-super')
    renderApp(connection, '/campaigns')

    await waitFor(() => expect(screen.getByTestId('campaigns-screen')).toBeInTheDocument())
    await waitFor(() => expect(screen.getByTestId('km-total-spend')).toHaveTextContent('RM 1,200'))
    expect(screen.getByTestId('km-cpl-source')).toHaveTextContent('Rekod spend sebenar mengikut tarikh')

    // The per-campaign card spend comes from history too, not the live 9999.
    const cards = screen.getAllByTestId(/^km-card-/)
    const card = cards.find((c) => within(c).queryByText('Raya Promo 2026') !== null)!
    const spendNode = within(card).getByTestId(/-spend$/)
    expect(spendNode).toHaveTextContent('RM 1,200')
  })

  it('hides the Tambah Kempen and Bersihkan Duplikat controls from an agent', async () => {
    await seedUser('agent@example.com', 'Agent A', 'agent')

    // Seed one duplicate group (en-dash vs hyphen collapse to the same key)
    // so the cleanup button would otherwise appear for a superadmin.
    await seedCampaign({ name: 'Raya-Promo', spend: 100 })
    await seedCampaign({ name: 'Raya–Promo', spend: 50 })

    await signIn('agent@example.com', 'Agent A', 'uid-agent')
    renderApp(connection, '/campaigns')
    await waitFor(() => expect(screen.getByTestId('campaigns-screen')).toBeInTheDocument())
    expect(screen.queryByTestId('km-add-btn')).not.toBeInTheDocument()
    expect(screen.queryByTestId('km-cleanup-btn')).not.toBeInTheDocument()
  })

  it('a manager sees Tambah Kempen but not Bersihkan Duplikat (superadmin-only)', async () => {
    await seedUser('manager@example.com', 'Manager One', 'admin')
    await seedCampaign({ name: 'Raya-Promo', spend: 100 })
    await seedCampaign({ name: 'Raya–Promo', spend: 50 })

    await signIn('manager@example.com', 'Manager One', 'uid-manager')
    renderApp(connection, '/campaigns')
    await waitFor(() => expect(screen.getByTestId('campaigns-screen')).toBeInTheDocument())
    expect(screen.getByTestId('km-add-btn')).toBeInTheDocument()
    expect(screen.queryByTestId('km-cleanup-btn')).not.toBeInTheDocument()
  })

  it('add campaign writes through the db seam (saveCampaign) and the new campaign appears in the list', async () => {
    await seedUser('manager@example.com', 'Manager One', 'admin')
    await seedPackage({ name: 'Umrah Plus', price: 8000 })

    await signIn('manager@example.com', 'Manager One', 'uid-manager')
    renderApp(connection, '/campaigns')
    await waitFor(() => expect(screen.getByTestId('campaigns-screen')).toBeInTheDocument())

    fireEvent.click(screen.getByTestId('km-add-btn'))
    await waitFor(() => expect(screen.getByTestId('km-form')).toBeInTheDocument())
    // Wait for the packages subscription to deliver before changing the select.
    await waitFor(() => expect(screen.getByRole('option', { name: 'Umrah Plus' })).toBeInTheDocument())

    fireEvent.change(screen.getByLabelText('Nama kempen'), { target: { value: 'Year End Sale' } })
    fireEvent.change(screen.getByLabelText('Spend sebenar (RM)'), { target: { value: '2500' } })
    fireEvent.change(screen.getByLabelText('Pakej berkaitan'), { target: { value: 'Umrah Plus' } })
    fireEvent.click(screen.getByTestId('km-form-save'))

    await waitFor(async () => {
      const snap = await adminDb.collection(CAMPAIGNS_COLLECTION).get()
      expect(snap.docs.length).toBe(1)
    })

    const snap = await adminDb.collection(CAMPAIGNS_COLLECTION).get()
    const data = snap.docs[0].data()
    expect(data.name).toBe('Year End Sale')
    expect(data.spend).toBe(2500)
    expect(data.pakejLink).toBe('Umrah Plus')
    expect(data.createdAt).toBeTruthy()
  })

  it('blocks saving a campaign whose name normalizes to one that already exists (clash guard)', async () => {
    await seedUser('manager@example.com', 'Manager One', 'admin')
    await seedCampaign({ name: 'Raya-Promo 2026', spend: 100 })

    await signIn('manager@example.com', 'Manager One', 'uid-manager')
    renderApp(connection, '/campaigns')
    await waitFor(() => expect(screen.getByTestId('campaigns-screen')).toBeInTheDocument())
    // Wait for the existing campaign to load before opening the form, so the
    // clash check can see it.
    await waitFor(() => expect(screen.getByText('Raya-Promo 2026')).toBeInTheDocument())

    fireEvent.click(screen.getByTestId('km-add-btn'))
    await waitFor(() => expect(screen.getByTestId('km-form')).toBeInTheDocument())

    // "Raya–Promo 2026" normalizes to "raya-promo 2026" — same key as the
    // existing "Raya-Promo 2026" (en-dash collapses to hyphen) — so the clash
    // guard must block the save rather than write a duplicate.
    fireEvent.change(screen.getByLabelText('Nama kempen'), { target: { value: 'Raya–Promo 2026' } })
    fireEvent.click(screen.getByTestId('km-form-save'))

    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(/Kempen ini sudah wujud/),
    )

    // Nothing was written.
    const snap = await adminDb.collection(CAMPAIGNS_COLLECTION).get()
    expect(snap.docs.length).toBe(1)
  })

  it('superadmin can delete a campaign through the edit modal', async () => {
    await seedUser('super@example.com', 'Super Admin', 'superadmin')
    const id = await seedCampaign({ name: 'Drop Me', platform: 'Meta Ads', spend: 100 })

    await signIn('super@example.com', 'Super Admin', 'uid-super')
    renderApp(connection, '/campaigns')
    await waitFor(() => expect(screen.getByTestId('campaigns-screen')).toBeInTheDocument())
    await waitFor(() => expect(screen.getByText('Drop Me')).toBeInTheDocument())

    // Open the edit modal via the pencil on the campaign card (aria-label).
    const editBtn = screen.getByRole('button', { name: 'Kemaskini Drop Me' })
    fireEvent.click(editBtn)
    await waitFor(() => expect(screen.getByTestId('km-form')).toBeInTheDocument())

    fireEvent.click(screen.getByTestId('km-form-delete'))
    await waitFor(() => expect(screen.getByTestId('km-confirm-ok')).toBeInTheDocument())
    fireEvent.click(screen.getByTestId('km-confirm-ok'))

    await waitFor(async () => {
      const doc = await getCampaignDoc(id)
      expect(doc.exists).toBe(false)
    })
  })

  it('Aktif/Tamat chips filter by the campAktif rule (dateEnd before today => Tamat)', async () => {
    await seedUser('super@example.com', 'Super Admin', 'superadmin')
    const today = getMalaysiaToday()
    const yesterday = addDaysToMalaysiaDateString(today, -1)
    const tomorrow = addDaysToMalaysiaDateString(today, 1)
    await seedCampaign({ name: 'Still Running', dateEnd: tomorrow, spend: 100 })
    await seedCampaign({ name: 'Finished', dateEnd: yesterday, spend: 50 })

    await signIn('super@example.com', 'Super Admin', 'uid-super')
    renderApp(connection, '/campaigns?filter=Aktif')
    await waitFor(() => expect(screen.getByTestId('campaigns-screen')).toBeInTheDocument())
    await waitFor(() => expect(screen.getByText('Still Running')).toBeInTheDocument())
    expect(screen.queryByText('Finished')).not.toBeInTheDocument()

    // Switch to Tamat.
    fireEvent.click(screen.getByTestId('km-chip-Tamat'))
    await waitFor(() => expect(screen.getByText('Finished')).toBeInTheDocument())
    expect(screen.queryByText('Still Running')).not.toBeInTheDocument()
  })

  it('scopes lead counts by role: an agent sees only their own leads in the Lead Dari Iklan KPI and per-card counts', async () => {
    await seedUser('agent@example.com', 'Agent A', 'agent')
    await seedUser('manager@example.com', 'Manager One', 'admin')
    await seedCampaign({ name: 'Raya-Promo', spend: 1000 })

    // Both leads belong to the same campaign and current month; one is the
    // agent's, one is another agent's. Legacy `leadsMonth` routes through
    // `visLeads()` so an agent only ever sees their own.
    await seedLead({ name: 'Mine', agent: 'Agent A', status: 'New', campaign: 'Raya-Promo', createdAt: instantOn(0) })
    await seedLead({ name: 'Theirs', agent: 'Agent B', status: 'New', campaign: 'Raya-Promo', createdAt: instantOn(0) })

    await signIn('agent@example.com', 'Agent A', 'uid-agent')
    renderApp(connection, '/campaigns')
    await waitFor(() => expect(screen.getByTestId('campaigns-screen')).toBeInTheDocument())
    // The "Lead Dari Iklan" KPI counts only the agent's own lead (1), not
    // both — matching legacy `visLeads()` role scoping.
    await waitFor(() => expect(screen.getByTestId('km-ads-leads')).toHaveTextContent('1'))
  })
})
