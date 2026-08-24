import { createFileRoute, useNavigate, type SearchSchemaInput } from '@tanstack/react-router'
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent, type FormEvent } from 'react'
import { useAuth } from '../../lib/auth/auth-context'
import { useCollection } from '../../lib/hooks/use-collection'
import {
  subscribeToPackages,
  addPackage,
  updatePackage,
  deletePackage,
  type PackageRecord,
} from '../../lib/db/packages'
import { uploadPackageImage, removePackageImage } from '../../lib/storage'
import { roomRate, ROOM_CODES, type RoomCode } from '../../lib/domain/pricing'
import { isManager, isSuperadmin } from '../../lib/domain/roles'
import { formatRM } from '../../lib/format'
import { ConfirmModal } from '../../components/ConfirmModal'
import type { FirebaseConnection } from '../../lib/firebase'

export interface PackagesSearch {
  filter: string
  q: string
}

const DEFAULT_SEARCH: PackagesSearch = { filter: 'semua', q: '' }

const CATEGORIES = ['Umrah', 'Haji', 'Pelancongan'] as const
const CATEGORY_COLORS: Record<string, string> = {
  Umrah: '#2563eb',
  Haji: '#16a34a',
  Pelancongan: '#f59e0b',
}

export const Route = createFileRoute('/_authenticated/packages')({
  validateSearch: (search: Partial<PackagesSearch> & SearchSchemaInput): PackagesSearch => ({
    filter: typeof search.filter === 'string' && search.filter ? search.filter : DEFAULT_SEARCH.filter,
    q: typeof search.q === 'string' ? search.q : DEFAULT_SEARCH.q,
  }),
  component: PackagesRoute,
})

function PackagesRoute() {
  const auth = useAuth()
  const { firebase } = Route.useRouteContext()
  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })

  const packages = useCollection(firebase.db, subscribeToPackages)

  const user = auth.status === 'authenticated' ? auth.user : null
  const canEdit = isManager(user?.role ?? 'agent')
  const canDelete = isSuperadmin(user?.role ?? 'agent')

  const categories = useMemo(() => {
    const cats: string[] = []
    packages.forEach((p) => {
      const cat = String(p.cat ?? 'Umrah')
      if (!cats.includes(cat)) cats.push(cat)
    })
    return cats
  }, [packages])

  const filtered = useMemo(() => {
    const q = search.q.trim().toLowerCase()
    return packages.filter((p) => {
      const cat = String(p.cat ?? 'Umrah')
      if (search.filter !== 'semua' && cat !== search.filter) return false
      if (q && !(`${p.name ?? ''} ${p.desc ?? ''}`.toLowerCase().includes(q))) return false
      return true
    })
  }, [packages, search.filter, search.q])

  function updateSearch(patch: Partial<PackagesSearch>) {
    navigate({ replace: true, search: (prev) => ({ ...prev, ...patch }) })
  }

  const [editing, setEditing] = useState<{ id: string; pkg: PackageRecord } | null>(null)
  const [showAdd, setShowAdd] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState<PackageRecord | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)

  useEffect(() => {
    if (!toast) return
    const id = setTimeout(() => setToast(null), 3000)
    return () => clearTimeout(id)
  }, [toast])

  async function handleDelete() {
    if (!confirmDelete) return
    setBusy(true)
    setError(null)
    try {
      // Remove the Storage image first (if any). If this fails, surface the
      // error rather than silently proceeding — ticket 27's whole point is
      // to not orphan Storage objects the way legacy `slotBuang` did.
      const imgUrl = String(confirmDelete.img ?? '')
      if (imgUrl) {
        await removePackageImage(firebase, imgUrl)
      }
      await deletePackage(firebase.db, confirmDelete._id)
      setConfirmDelete(null)
      setToast('Pakej dipadam.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ralat tidak diketahui.')
    } finally {
      setBusy(false)
    }
  }

  const chips = [{ label: 'Semua', value: 'semua', color: '#9aa5ba' }].concat(
    (categories.length ? categories : [...CATEGORIES]).map((cat) => ({
      label: cat,
      value: cat,
      color: CATEGORY_COLORS[cat] ?? '#6366f1',
    })),
  )

  return (
    <div className="campaigns-screen" data-testid="packages-screen">
      <div className="card">
        <div className="km-fhd">
          <div style={{ flex: 1, minWidth: 220 }}>
            <div className="ct">Katalog Pakej</div>
            <div className="cs">
              {canEdit ? 'Klik gambar untuk muat naik · hover kad untuk kemaskini' : 'Senarai pakej semasa'}
            </div>
          </div>
          <div className="leads-chips" role="tablist" aria-label="Tapis pakej">
            {chips.map((ch) => (
              <button
                key={ch.value}
                type="button"
                className={`as-chip${search.filter === ch.value ? ' on' : ''}`}
                data-testid={`pk-chip-${ch.value}`}
                onClick={() => updateSearch({ filter: ch.value })}
              >
                <span className="sq" style={{ background: ch.color }} />
                {ch.label}
              </button>
            ))}
          </div>
          <input
            className="leads-search km-search"
            type="search"
            placeholder="Cari pakej..."
            value={search.q}
            onChange={(e) => updateSearch({ q: e.target.value })}
            aria-label="Cari pakej"
          />
          {canEdit ? (
            <button
              type="button"
              className="btn-b"
              data-testid="pk-add-btn"
              onClick={() => setShowAdd(true)}
            >
              Tambah Pakej
            </button>
          ) : null}
        </div>
      </div>

      {filtered.length ? (
        <div className="km-grid">
          {filtered.map((pkg) => (
            <PackageCard
              key={pkg._id}
              pkg={pkg}
              firebase={firebase}
              canEdit={canEdit}
              onEdit={() => setEditing({ id: pkg._id, pkg })}
              onToast={setToast}
            />
          ))}
        </div>
      ) : (
        <div className="card empty">
          <div className="empty-t">Tiada pakej ditemui</div>
          <div className="empty-s">Tambah pakej pertama anda dengan butang di atas</div>
        </div>
      )}

      {showAdd && canEdit ? (
        <PackageFormModal
          mode="add"
          busy={busy}
          error={error}
          onClose={() => {
            setShowAdd(false)
            setError(null)
          }}
          onSubmit={async (data) => {
            setBusy(true)
            setError(null)
            try {
              await addPackage(firebase.db, data)
              setShowAdd(false)
              setToast('Pakej disimpan.')
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Ralat tidak diketahui.')
            } finally {
              setBusy(false)
            }
          }}
        />
      ) : null}

      {editing && canEdit ? (
        <PackageFormModal
          mode="edit"
          pkg={editing.pkg}
          busy={busy}
          error={error}
          canDelete={canDelete}
          onClose={() => {
            setEditing(null)
            setError(null)
          }}
          onSubmit={async (data) => {
            setBusy(true)
            setError(null)
            try {
              await updatePackage(firebase.db, editing.id, data)
              setEditing(null)
              setToast('Pakej disimpan.')
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Ralat tidak diketahui.')
            } finally {
              setBusy(false)
            }
          }}
          onDelete={() => {
            setConfirmDelete(editing.pkg)
            setEditing(null)
          }}
        />
      ) : null}

      {confirmDelete && canDelete ? (
        <ConfirmModal
          title="Padam Pakej"
          body={
            <>
              Pakej <b>{String(confirmDelete.name ?? '')}</b> akan dipadam kekal.
            </>
          }
          okLabel="Padam pakej"
          busy={busy}
          error={error}
          testIdPrefix="pk"
          onConfirm={handleDelete}
          onCancel={() => {
            setConfirmDelete(null)
            setError(null)
          }}
        />
      ) : null}

      {toast ? (
        <div className="km-toast" role="status" data-testid="pk-toast">
          {toast}
        </div>
      ) : null}
    </div>
  )
}

function PackageCard({
  pkg,
  firebase,
  canEdit,
  onEdit,
  onToast,
}: {
  pkg: PackageRecord
  firebase: FirebaseConnection
  canEdit: boolean
  onEdit: () => void
  onToast: (msg: string) => void
}) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  const [dragOver, setDragOver] = useState(false)

  const imgUrl = String(pkg.img ?? '')

  async function handleFile(file: File) {
    if (!file.type || !file.type.startsWith('image/')) {
      onToast('Sila pilih fail gambar sahaja')
      return
    }
    setUploading(true)
    onToast('Memuat naik gambar…')
    try {
      const url = await uploadPackageImage(firebase, pkg._id, file, file.name)
      await updatePackage(firebase.db, pkg._id, { img: url })
      onToast('Gambar pakej dikemaskini')
    } catch (err) {
      onToast(err instanceof Error ? `Ralat: ${err.message}` : 'Ralat muat naik')
    } finally {
      setUploading(false)
    }
  }

  async function handleRemoveImage() {
    if (!imgUrl) return
    setUploading(true)
    try {
      await removePackageImage(firebase, imgUrl)
      await updatePackage(firebase.db, pkg._id, { img: '' })
      onToast('Gambar dibuang')
    } catch (err) {
      onToast(err instanceof Error ? `Ralat: ${err.message}` : 'Ralat')
    } finally {
      setUploading(false)
    }
  }

  function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault()
    setDragOver(false)
    if (!canEdit) return
    const file = e.dataTransfer.files?.[0]
    if (file) handleFile(file)
  }

  const cat = String(pkg.cat ?? 'Umrah')
  const catColor = CATEGORY_COLORS[cat] ?? '#6366f1'

  return (
    <div className="card pad km-card" data-testid={`pk-card-${pkg._id}`}>
      {canEdit ? (
        <button
          type="button"
          className="pk-edit"
          title="Kemaskini pakej"
          aria-label={`Kemaskini ${String(pkg.name ?? '')}`}
          data-testid={`pk-edit-${pkg._id}`}
          onClick={onEdit}
        >
          ✎
        </button>
      ) : null}

      {/* Image slot — click to browse, drag-and-drop to upload. */}
      <div
        className={`pk-imgslot${imgUrl ? ' filled' : ''}${dragOver ? ' over' : ''}`}
        data-testid={`pk-imgslot-${pkg._id}`}
        onClick={() => canEdit && fileInputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault()
          setDragOver(true)
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
        style={{ cursor: canEdit ? 'pointer' : 'default' }}
      >
        {imgUrl ? (
          <img src={imgUrl} alt={String(pkg.name ?? '')} style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: '8px' }} data-testid={`pk-img-${pkg._id}`} />
        ) : (
          <div style={{ padding: '20px', textAlign: 'center', color: '#79869e', fontSize: '13px' }}>
            {uploading ? 'Memuat naik…' : canEdit ? '📷 Klik atau drag gambar ke sini' : 'Tiada gambar'}
          </div>
        )}
        {canEdit && imgUrl ? (
          <button
            type="button"
            title="Buang gambar"
            data-testid={`pk-img-remove-${pkg._id}`}
            onClick={(e) => {
              e.stopPropagation()
              handleRemoveImage()
            }}
            style={{ position: 'absolute', top: '4px', right: '4px', background: 'rgba(0,0,0,0.6)', color: '#fff', border: 'none', borderRadius: '50%', width: '24px', height: '24px', cursor: 'pointer', fontSize: '14px' }}
          >
            ×
          </button>
        ) : null}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          style={{ display: 'none' }}
          onChange={(e: ChangeEvent<HTMLInputElement>) => {
            const file = e.target.files?.[0]
            if (file) handleFile(file)
            e.target.value = ''
          }}
        />
      </div>

      <div style={{ marginTop: '12px' }}>
        <span className="pk-tag" style={{ background: `${catColor}1a`, color: catColor }}>{cat}</span>
      </div>
      <div className="km-name" style={{ fontSize: '15px', fontWeight: 700, marginTop: '6px' }}>{String(pkg.name ?? '')}</div>
      {pkg.desc ? <div style={{ fontSize: '12px', color: '#79869e', marginTop: '2px' }}>{String(pkg.desc)}</div> : null}

      <div className="pkg-room-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px', marginTop: '12px' }}>
        {ROOM_CODES.map((code) => (
          <div key={code} style={{ background: '#f8fafc', borderRadius: '6px', padding: '10px', textAlign: 'center' }}>
            <div style={{ fontSize: '10px', fontWeight: 600, color: '#4a5568', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
              Bilik {code.slice(1)} Pax
            </div>
            <div style={{ fontSize: '15px', fontWeight: 700, color: '#1e40af', marginTop: '2px' }}>
              {formatRM(roomRate(pkg, code, false))}
            </div>
            <div style={{ fontSize: '10px', color: '#79869e' }}>seorang</div>
          </div>
        ))}
      </div>
    </div>
  )
}

interface PackageFormData {
  name: string
  price: number
  cat: string
  desc: string
  bilik: { b2: number; b3: number; b4: number }
  [field: string]: unknown
}

function PackageFormModal({
  mode,
  pkg,
  busy,
  error,
  canDelete,
  onClose,
  onSubmit,
  onDelete,
}: {
  mode: 'add' | 'edit'
  pkg?: PackageRecord
  busy: boolean
  error: string | null
  canDelete?: boolean
  onClose: () => void
  onSubmit: (data: PackageFormData) => void
  onDelete?: () => void
}) {
  const [name, setName] = useState(String(pkg?.name ?? ''))
  const [price, setPrice] = useState(String(pkg?.price ?? ''))
  const [cat, setCat] = useState(String(pkg?.cat ?? 'Umrah'))
  const [desc, setDesc] = useState(String(pkg?.desc ?? ''))
  const b = (pkg?.bilk ?? {}) as Partial<Record<RoomCode, unknown>>
  const [b2, setB2] = useState(String(b.b2 ?? ''))
  const [b3, setB3] = useState(String(b.b3 ?? ''))
  const [b4, setB4] = useState(String(b.b4 ?? ''))
  const [localError, setLocalError] = useState<string | null>(null)

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    const trimmedName = name.trim()
    if (!trimmedName) {
      setLocalError('Nama pakej wajib.')
      return
    }
    setLocalError(null)
    onSubmit({
      name: trimmedName,
      price: parseFloat(price) || 0,
      cat,
      desc: desc.trim(),
      bilik: {
        b2: parseFloat(b2) || 0,
        b3: parseFloat(b3) || 0,
        b4: parseFloat(b4) || 0,
      },
    })
  }

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-title">{mode === 'add' ? 'Tambah Pakej' : 'Kemaskini Pakej'}</div>
        <form className="km-form" data-testid="pk-form" onSubmit={handleSubmit}>
          <div className="f-grid">
            <div className="f-row">
              <label className="f-lb" htmlFor="pk-name">Nama pakej</label>
              <input className="f-in" id="pk-name" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="f-row">
              <label className="f-lb" htmlFor="pk-cat">Kategori</label>
              <select className="f-in" id="pk-cat" value={cat} onChange={(e) => setCat(e.target.value)}>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="f-row">
            <label className="f-lb" htmlFor="pk-desc">Keterangan ringkas</label>
            <input className="f-in" id="pk-desc" value={desc} onChange={(e) => setDesc(e.target.value)} />
          </div>
          <div className="f-row">
            <label className="f-lb" htmlFor="pk-price">Harga asas / seorang (RM)</label>
            <input className="f-in" id="pk-price" type="number" min={0} step="10" value={price} onChange={(e) => setPrice(e.target.value)} />
          </div>
          <div className="f-grid">
            <div className="f-row">
              <label className="f-lb" htmlFor="pk-b4">Bilik 4 (b4) RM</label>
              <input className="f-in" id="pk-b4" type="number" min={0} step="10" value={b4} onChange={(e) => setB4(e.target.value)} />
            </div>
            <div className="f-row">
              <label className="f-lb" htmlFor="pk-b3">Bilik 3 (b3) RM</label>
              <input className="f-in" id="pk-b3" type="number" min={0} step="10" value={b3} onChange={(e) => setB3(e.target.value)} />
            </div>
          </div>
          <div className="f-row">
            <label className="f-lb" htmlFor="pk-b2">Bilik 2 (b2) RM</label>
            <input className="f-in" id="pk-b2" type="number" min={0} step="10" value={b2} onChange={(e) => setB2(e.target.value)} />
          </div>
          {(localError || error) ? (
            <div className="lead-form-error" role="alert">{localError || error}</div>
          ) : null}
          <div className="km-form-ft">
            {canDelete && onDelete ? (
              <button
                type="button"
                className="btn-danger"
                data-testid="pk-form-delete"
                onClick={onDelete}
                disabled={busy}
              >
                Padam
              </button>
            ) : null}
            <div style={{ flex: 1 }} />
            <button type="button" className="btn-ghost" onClick={onClose} disabled={busy}>Batal</button>
            <button type="submit" className="btn-b" disabled={busy} data-testid="pk-form-save">
              {busy ? 'Menyimpan...' : 'Simpan'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
