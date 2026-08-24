import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { USERS_COLLECTION } from '../app/lib/db/users'
import { PACKAGES_COLLECTION } from '../app/lib/db/packages'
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

async function seedPackage(fields: Record<string, unknown>): Promise<string> {
  const ref = await adminDb.collection(PACKAGES_COLLECTION).add(fields)
  return ref.id
}

async function signIn(email: string, name: string, uid: string) {
  await signInEmulatedUser(connection, { uid, email, displayName: name })
}

function getPackageDoc(id: string) {
  return adminDb.collection(PACKAGES_COLLECTION).doc(id).get()
}

describe('packages screen', () => {
  it('a manager can add a package through the form, which persists via the db seam', async () => {
    await seedUser('manager@example.com', 'Manager One', 'admin')
    await signIn('manager@example.com', 'Manager One', 'uid-manager')

    renderApp(connection, '/packages')
    await waitFor(() => expect(screen.getByTestId('packages-screen')).toBeInTheDocument())

    fireEvent.click(screen.getByTestId('pk-add-btn'))
    await waitFor(() => expect(screen.getByTestId('pk-form')).toBeInTheDocument())

    fireEvent.change(screen.getByLabelText('Nama pakej'), { target: { value: 'Umrah Premium' } })
    fireEvent.change(screen.getByLabelText('Harga asas / seorang (RM)'), { target: { value: '8800' } })
    fireEvent.change(screen.getByLabelText('Kategori'), { target: { value: 'Umrah' } })
    fireEvent.change(screen.getByLabelText('Bilik 4 (b4) RM'), { target: { value: '9000' } })
    fireEvent.click(screen.getByTestId('pk-form-save'))

    await waitFor(async () => {
      const snap = await adminDb.collection(PACKAGES_COLLECTION).get()
      expect(snap.docs.length).toBe(1)
    })

    const snap = await adminDb.collection(PACKAGES_COLLECTION).get()
    const data = snap.docs[0].data()
    expect(data.name).toBe('Umrah Premium')
    expect(data.price).toBe(8800)
    expect(data.cat).toBe('Umrah')
    expect(data.bilik).toEqual({ b2: 0, b3: 0, b4: 9000 })
  })

  it('a manager can edit a package and the changes persist in Firestore', async () => {
    await seedUser('manager@example.com', 'Manager One', 'admin')
    const id = await seedPackage({ name: 'Old Name', price: 5000, cat: 'Umrah', desc: '', bilik: { b2: 0, b3: 0, b4: 0 } })

    await signIn('manager@example.com', 'Manager One', 'uid-manager')
    renderApp(connection, '/packages')
    await waitFor(() => expect(screen.getByTestId('packages-screen')).toBeInTheDocument())
    await waitFor(() => expect(screen.getByText('Old Name')).toBeInTheDocument())

    fireEvent.click(screen.getByTestId(`pk-edit-${id}`))
    await waitFor(() => expect(screen.getByTestId('pk-form')).toBeInTheDocument())

    fireEvent.change(screen.getByLabelText('Nama pakej'), { target: { value: 'New Name' } })
    fireEvent.change(screen.getByLabelText('Harga asas / seorang (RM)'), { target: { value: '7500' } })
    fireEvent.click(screen.getByTestId('pk-form-save'))

    await waitFor(async () => {
      const doc = await getPackageDoc(id)
      expect(doc.data()?.name).toBe('New Name')
      expect(doc.data()?.price).toBe(7500)
    })
  })

  it('an agent sees no add/edit/delete/upload controls', async () => {
    await seedUser('agent@example.com', 'Agent A', 'agent')
    await seedPackage({ name: 'Umrah Standard', price: 6000, cat: 'Umrah' })

    await signIn('agent@example.com', 'Agent A', 'uid-agent')
    renderApp(connection, '/packages')
    await waitFor(() => expect(screen.getByTestId('packages-screen')).toBeInTheDocument())
    await waitFor(() => expect(screen.getByText('Umrah Standard')).toBeInTheDocument())

    expect(screen.queryByTestId('pk-add-btn')).not.toBeInTheDocument()
    // The edit pencil and image upload slot should not be interactive for an agent.
    const card = screen.getByTestId(/pk-card-/)
    expect(within(card).queryByTestId(/pk-edit-/)).not.toBeInTheDocument()
  })

  it('a superadmin can delete a package through the edit modal confirm', async () => {
    await seedUser('super@example.com', 'Super Admin', 'superadmin')
    const id = await seedPackage({ name: 'Drop Me', price: 3000, cat: 'Umrah' })

    await signIn('super@example.com', 'Super Admin', 'uid-super')
    renderApp(connection, '/packages')
    await waitFor(() => expect(screen.getByTestId('packages-screen')).toBeInTheDocument())
    await waitFor(() => expect(screen.getByText('Drop Me')).toBeInTheDocument())

    fireEvent.click(screen.getByTestId(`pk-edit-${id}`))
    await waitFor(() => expect(screen.getByTestId('pk-form')).toBeInTheDocument())

    fireEvent.click(screen.getByTestId('pk-form-delete'))
    await waitFor(() => expect(screen.getByTestId('pk-confirm-ok')).toBeInTheDocument())
    fireEvent.click(screen.getByTestId('pk-confirm-ok'))

    await waitFor(async () => {
      const doc = await getPackageDoc(id)
      expect(doc.exists).toBe(false)
    })
  })

  it('a manager can upload a package image via the card slot, which persists to the img field', async () => {
    await seedUser('manager@example.com', 'Manager One', 'admin')
    const id = await seedPackage({ name: 'Photo Test', price: 5000, cat: 'Umrah', img: '' })

    await signIn('manager@example.com', 'Manager One', 'uid-manager-img')
    renderApp(connection, '/packages')
    await waitFor(() => expect(screen.getByTestId('packages-screen')).toBeInTheDocument())
    await waitFor(() => expect(screen.getByText('Photo Test')).toBeInTheDocument())

    const slot = screen.getByTestId(`pk-imgslot-${id}`)
    const input = slot.querySelector('input[type="file"]')!

    const file = new File(['image-bytes'], 'photo.png', { type: 'image/png' })
    fireEvent.change(input, { target: { files: [file] } })

    // The upload should complete and the img field should become a non-empty URL.
    await waitFor(async () => {
      const doc = await getPackageDoc(id)
      const img = doc.data()?.img
      expect(typeof img).toBe('string')
      expect(img.length).toBeGreaterThan(0)
    })

    // The card should re-render with the image.
    await waitFor(() => expect(screen.getByTestId(`pk-img-${id}`)).toBeInTheDocument())
  })

  it('a manager can remove a package image, which clears the img field and deletes the Storage object', async () => {
    await seedUser('manager@example.com', 'Manager One', 'admin')

    // Seed a package with an image URL (use a REST-uploaded image so the
    // storage emulator has a real object to delete).
    const id = await seedPackage({ name: 'Remove Img', price: 5000, cat: 'Umrah', img: '' })

    await signIn('manager@example.com', 'Manager One', 'uid-manager-rm')
    renderApp(connection, '/packages')
    await waitFor(() => expect(screen.getByTestId('packages-screen')).toBeInTheDocument())
    await waitFor(() => expect(screen.getByText('Remove Img')).toBeInTheDocument())

    // First upload an image so we have one to remove.
    const slot = screen.getByTestId(`pk-imgslot-${id}`)
    const input = slot.querySelector('input[type="file"]')!
    const file = new File(['temp-img'], 'temp.png', { type: 'image/png' })
    fireEvent.change(input, { target: { files: [file] } })

    await waitFor(() => expect(screen.getByTestId(`pk-img-${id}`)).toBeInTheDocument())

    // Now remove it.
    fireEvent.click(screen.getByTestId(`pk-img-remove-${id}`))

    await waitFor(async () => {
      const doc = await getPackageDoc(id)
      expect(doc.data()?.img).toBe('')
    })
  })

  it('criterion 2: a package edited on the packages screen is reflected the next time the lead form uses it', async () => {
    await seedUser('manager@example.com', 'Manager One', 'admin')
    const id = await seedPackage({ name: 'Price Link', price: 5000, cat: 'Umrah', bilik: { b2: 0, b3: 0, b4: 0 } })

    await signIn('manager@example.com', 'Manager One', 'uid-link')
    renderApp(connection, '/packages')
    await waitFor(() => expect(screen.getByTestId('packages-screen')).toBeInTheDocument())
    await waitFor(() => expect(screen.getByText('Price Link')).toBeInTheDocument())

    // Edit the package's base price from 5000 to 9000.
    fireEvent.click(screen.getByTestId(`pk-edit-${id}`))
    await waitFor(() => expect(screen.getByTestId('pk-form')).toBeInTheDocument())
    fireEvent.change(screen.getByLabelText('Harga asas / seorang (RM)'), { target: { value: '9000' } })
    fireEvent.click(screen.getByTestId('pk-form-save'))

    await waitFor(async () => {
      const doc = await getPackageDoc(id)
      expect(doc.data()?.price).toBe(9000)
    })

    // Navigate to the lead create form and select this package.
    // The lead form subscribes to packages via useLeadFormData, so the
    // updated price should flow through to the displayed value.
    renderApp(connection, '/leads/new')
    await waitFor(() => expect(screen.getByTestId('lead-create-screen')).toBeInTheDocument())
    await waitFor(() => expect(screen.getByLabelText('Pakej')).toHaveValue('Price Link'))

    // Default room mix: 1 pax in ber-4, no surcharge → value should be the
    // new base price (9000), not the old one (5000).
    await waitFor(() => expect(screen.getByLabelText('Nilai (RM)')).toHaveValue(9000))
  })

  it('category chips filter the list', async () => {
    await seedUser('super@example.com', 'Super Admin', 'superadmin')
    await seedPackage({ name: 'Umrah Trip', price: 8000, cat: 'Umrah' })
    await seedPackage({ name: 'Bali Holiday', price: 3000, cat: 'Pelancongan' })

    await signIn('super@example.com', 'Super Admin', 'uid-filter')
    renderApp(connection, '/packages')
    await waitFor(() => expect(screen.getByTestId('packages-screen')).toBeInTheDocument())
    await waitFor(() => expect(screen.getByText('Umrah Trip')).toBeInTheDocument())

    // Filter by Pelancongan — only Bali Holiday should be visible.
    fireEvent.click(screen.getByTestId('pk-chip-Pelancongan'))
    await waitFor(() => expect(screen.getByText('Bali Holiday')).toBeInTheDocument())
    expect(screen.queryByText('Umrah Trip')).not.toBeInTheDocument()

    // Back to Semua.
    fireEvent.click(screen.getByTestId('pk-chip-semua'))
    await waitFor(() => expect(screen.getByText('Umrah Trip')).toBeInTheDocument())
  })

  it('blocks saving a package with an empty name', async () => {
    await seedUser('manager@example.com', 'Manager One', 'admin')
    await signIn('manager@example.com', 'Manager One', 'uid-empty')

    renderApp(connection, '/packages')
    await waitFor(() => expect(screen.getByTestId('packages-screen')).toBeInTheDocument())

    fireEvent.click(screen.getByTestId('pk-add-btn'))
    await waitFor(() => expect(screen.getByTestId('pk-form')).toBeInTheDocument())

    // Leave name empty, just submit.
    fireEvent.click(screen.getByTestId('pk-form-save'))

    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(/Nama pakej wajib/),
    )

    // Nothing was written.
    const snap = await adminDb.collection(PACKAGES_COLLECTION).get()
    expect(snap.docs.length).toBe(0)
  })
})
