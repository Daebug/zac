import { useEffect, useRef, useState, type ReactNode } from 'react'
import { STATUS_LABEL, type MemberStatus } from '@shared/types'

// ── Icons: one 24px grid, 2px round strokes ─────────────────────────────────

const ICONS = {
  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z',
  users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
  wallet: 'M3 7a2 2 0 0 1 2-2h14v4M3 7v11a2 2 0 0 0 2 2h16V9H5a2 2 0 0 1-2-2M17 14.5h.01',
  phone: 'M7 2h10a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1M11 18h2',
  settings: 'M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1M15 4v4M9 10v4M17 16v4',
  plus: 'M12 5v14M5 12h14',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16M21 21l-4.3-4.3',
  download: 'M12 3v12M7 10l5 5 5-5M4 21h16',
  upload: 'M12 21V9M7 14l5-5 5 5M4 3h16',
  refresh: 'M3 12a9 9 0 0 1 15.5-6.2L21 8M21 3v5h-5M21 12a9 9 0 0 1-15.5 6.2L3 16M3 21v-5h5',
  edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  close: 'M6 6l12 12M18 6 6 18',
  check: 'M5 12l5 5L20 7',
  folder: 'M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  wifi: 'M2 8.5a15 15 0 0 1 20 0M5 12a10 10 0 0 1 14 0M8.5 15.5a5 5 0 0 1 7 0M12 19h.01',
  receipt: 'M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2zM9 8h6M9 12h6',
} as const

export type IconName = keyof typeof ICONS

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICONS[name]} />
    </svg>
  )
}

// ── Basics ──────────────────────────────────────────────────────────────────

type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost'

export function Button({ children, onClick, variant = 'secondary', icon, disabled, type = 'button' }: {
  children: ReactNode
  onClick?: () => void
  variant?: ButtonVariant
  icon?: IconName
  disabled?: boolean
  type?: 'button' | 'submit'
}) {
  return (
    <button type={type} className={`button ${variant}`} onClick={onClick} disabled={disabled}>
      {icon ? <Icon name={icon} /> : null}
      {children}
    </button>
  )
}

export function IconButton({ icon, label, onClick, danger }: { icon: IconName; label: string; onClick: () => void; danger?: boolean }) {
  return (
    <button type="button" className={`icon-button${danger ? ' danger' : ''}`} onClick={onClick} aria-label={label} title={label}>
      <Icon name={icon} />
    </button>
  )
}

export type Tone = 'success' | 'warning' | 'danger' | 'blue' | 'purple' | 'teal' | 'gold' | 'neutral'

export const Badge = ({ label, tone }: { label: string; tone: Tone }) => <span className={`badge tone-${tone}`}>{label}</span>

const STATUS_TONE: Record<MemberStatus, Tone> = { active: 'success', expiring_soon: 'warning', expired: 'danger' }
export const StatusBadge = ({ status }: { status: MemberStatus }) => <Badge label={STATUS_LABEL[status]} tone={STATUS_TONE[status]} />

const CATEGORY_TONE: Record<string, Tone> = { Barebow: 'blue', Compound: 'purple', Recurve: 'teal' }
export const CategoryBadge = ({ category }: { category: string | null }) =>
  category ? <Badge label={category} tone={CATEGORY_TONE[category] ?? 'neutral'} /> : null

export function Segmented<T extends string>({ options, value, onChange, label }: {
  options: readonly { value: T; label: string }[]
  value: T
  onChange: (value: T) => void
  label: string
}) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map(option => (
        <button key={option.value} type="button" className="segment" aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}>
          {option.label}
        </button>
      ))}
    </div>
  )
}

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (value: string) => void; placeholder: string }) {
  return (
    <label className="search">
      <Icon name="search" />
      <input value={value} onChange={event => onChange(event.target.value)} placeholder={placeholder} aria-label={placeholder} />
      {value ? <IconButton icon="close" label="Clear search" onClick={() => onChange('')} /> : null}
    </label>
  )
}

export function EmptyState({ icon, title, message }: { icon: IconName; title: string; message: string }) {
  return (
    <div className="empty">
      <div className="empty-icon"><Icon name={icon} size={28} /></div>
      <div className="empty-title">{title}</div>
      <div className="muted">{message}</div>
    </div>
  )
}

// ── Forms ───────────────────────────────────────────────────────────────────

export function Field({ label, required, hint, error, wide, children }: {
  label: string
  required?: boolean
  hint?: string
  error?: string
  wide?: boolean
  children: ReactNode
}) {
  return (
    <label className={`field${wide ? ' wide' : ''}`}>
      <span className="field-label">{label}{required ? <span className="required"> *</span> : null}</span>
      {children}
      {error ? <span className="field-error">{error}</span> : hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  )
}

export function SelectInput({ value, onChange, options, placeholder }: {
  value: string
  onChange: (value: string) => void
  options: readonly string[]
  placeholder?: string
}) {
  return (
    <select className="select" value={value} onChange={event => onChange(event.target.value)}>
      {placeholder !== undefined ? <option value="">{placeholder}</option> : null}
      {options.map(option => <option key={option} value={option}>{option}</option>)}
    </select>
  )
}

// ── Dialog ──────────────────────────────────────────────────────────────────

// Native modal dialog: traps focus and closes on Escape
export function Dialog({ title, onClose, onSubmit, children, footer }: {
  title: string
  onClose: () => void
  onSubmit?: () => void
  children: ReactNode
  footer: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
    // Start in the first field rather than on the close button
    ref.current?.querySelector<HTMLElement>('.dialog-body input, .dialog-body select, .dialog-body textarea')?.focus()
  }, [])
  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="dialog-title">
      <form method="dialog" onSubmit={(event) => {
        if (!onSubmit) return
        event.preventDefault()
        onSubmit()
      }}>
        <div className="dialog-head">
          <h2 id="dialog-title" className="dialog-title">{title}</h2>
          <IconButton icon="close" label="Close" onClick={onClose} />
        </div>
        <div className="dialog-body">{children}</div>
        <div className="dialog-foot">{footer}</div>
      </form>
    </dialog>
  )
}

// ── Toast ───────────────────────────────────────────────────────────────────

let showToast: (message: string) => void = () => {}

export function toast(message: string) {
  showToast(message)
}

// Short confirmation at the bottom of the window, e.g. "Saved 12 members to PDF"
export function ToastHost() {
  const [message, setMessage] = useState<string | null>(null)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    showToast = (text) => {
      setMessage(text)
      clearTimeout(timer)
      timer = setTimeout(() => setMessage(null), 3000)
    }
    return () => clearTimeout(timer)
  }, [])
  return message ? <div className="toast" role="status">{message}</div> : null
}

// Runs an action; a failure shows in an alert, so the message stays until it is read
export async function attempt(action: () => Promise<unknown>, success?: string) {
  try {
    await action()
    if (success) toast(success)
    return true
  } catch (error) {
    window.alert(error instanceof Error ? error.message : String(error))
    return false
  }
}
