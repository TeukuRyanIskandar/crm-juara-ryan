import type { ReactNode } from 'react'

export function ConfirmModal({
  title,
  body,
  okLabel,
  busy,
  error,
  testIdPrefix = 'km',
  onConfirm,
  onCancel,
}: {
  title: string
  body: ReactNode
  okLabel: string
  busy: boolean
  error: string | null
  testIdPrefix?: string
  onConfirm: () => void
  onCancel: () => void
}) {
  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" onClick={onCancel}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-title">{title}</div>
        <div className="km-confirm-body">{body}</div>
        {error ? <div className="lead-form-error" role="alert">{error}</div> : null}
        <div className="km-form-ft">
          <button type="button" className="btn-ghost" onClick={onCancel} disabled={busy}>Batal</button>
          <button
            type="button"
            className="btn-danger"
            onClick={onConfirm}
            disabled={busy}
            data-testid={`${testIdPrefix}-confirm-ok`}
          >
            {busy ? 'Memadam...' : okLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
