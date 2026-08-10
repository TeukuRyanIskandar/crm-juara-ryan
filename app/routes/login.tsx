import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useEffect, useState, type FormEvent } from 'react'
import { useAuth, type GateMessage } from '../lib/auth/auth-context'

export const Route = createFileRoute('/login')({ component: LoginPage })

function LoginPage() {
  const auth = useAuth()
  const navigate = useNavigate()

  useEffect(() => {
    if (auth.status === 'authenticated') {
      navigate({ to: '/', replace: true })
    }
  }, [auth.status, navigate])

  if (auth.status === 'authenticated') return null

  return (
    <div className="login-screen">
      <div className="login-card">
        <h1>Juara Travel CRM</h1>

        {auth.status === 'unregistered' && auth.pendingRequest ? (
          <RequestAccessForm email={auth.pendingRequest.email} onSubmit={auth.submitAccessRequest} />
        ) : (
          <>
            {auth.gateMessage ? <GateMessageBanner message={auth.gateMessage} /> : null}
            <button
              type="button"
              className="login-google-btn"
              disabled={auth.status === 'loading'}
              onClick={() => auth.signInWithGoogle()}
            >
              Sign in with Google
            </button>
          </>
        )}
      </div>
    </div>
  )
}

function GateMessageBanner({ message }: { message: GateMessage }) {
  return (
    <div className={`login-status login-status-${message.tone}`} role="status" data-testid="gate-message">
      <b>{message.title}</b>
      <p>{message.message}</p>
    </div>
  )
}

// Mirrors the legacy app's normalizePhoneMY (public/index.html:1423).
function normalizePhoneMY(raw: string): string {
  const digits = raw.replace(/\D/g, '')
  if (!digits) return ''
  if (digits.startsWith('60')) return digits
  if (digits.startsWith('0')) return '60' + digits.slice(1)
  return '60' + digits
}

function RequestAccessForm({
  email,
  onSubmit,
}: {
  email: string
  onSubmit: (input: { name: string; phone: string }) => Promise<void>
}) {
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setError(null)

    const normalizedPhone = normalizePhoneMY(phone)

    if (!name.trim()) {
      setError('Sila isi Nama Penuh.')
      return
    }
    if (normalizedPhone.length < 10) {
      setError('Sila isi No. WhatsApp yang sah (cth: 60123456789).')
      return
    }

    setSubmitting(true)
    try {
      await onSubmit({ name: name.trim(), phone: normalizedPhone })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ralat tidak diketahui.')
      setSubmitting(false)
    }
  }

  return (
    <form className="request-access-form" data-testid="request-access-form" onSubmit={handleSubmit}>
      <p className="request-access-intro">
        <b>{email}</b> belum diluluskan. Mohon akses di bawah:
      </p>
      <label htmlFor="ra-name">Nama penuh</label>
      <input id="ra-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Nama penuh" />
      <label htmlFor="ra-phone">No. WhatsApp</label>
      <input
        id="ra-phone"
        value={phone}
        onChange={(e) => setPhone(e.target.value)}
        placeholder="cth: 60123456789"
      />
      {error ? <div className="request-access-error">{error}</div> : null}
      <button type="submit" disabled={submitting}>
        Mohon Akses
      </button>
    </form>
  )
}
