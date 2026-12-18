import { useEffect, useState } from 'react'
import { DURATION_MONTH_OPTIONS, type Settings, type Status } from '@shared/types'
import { formatDateTime, parseAmount } from '@shared/utils'
import { call, useApi } from '../api'
import { attempt, Button, EmptyState, Field } from '../ui'

export function SettingsPage({ status }: { status: Status }) {
  const { data: settings } = useApi('getSettings')
  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">Settings</h1>
      </div>
      {settings ? <ClubDefaults settings={settings} /> : null}
      <AdminAccount email={status.adminEmail} />
      <Backups />
    </div>
  )
}

// Same settings as the phone's Club Defaults; they sync both ways
function ClubDefaults({ settings }: { settings: Settings }) {
  const [duration, setDuration] = useState(String(settings.default_duration_months))
  const [feeText, setFeeText] = useState(String(settings.default_fee))
  const [warningText, setWarningText] = useState(String(settings.expiry_warning_days))

  // A phone sync can change these while the page is open
  useEffect(() => {
    setDuration(String(settings.default_duration_months))
    setFeeText(String(settings.default_fee))
    setWarningText(String(settings.expiry_warning_days))
  }, [settings])

  const fee = parseAmount(feeText)
  const warning = /^\d+$/.test(warningText.trim()) && Number(warningText) <= 365 ? Number(warningText) : null

  const save = () => {
    if (fee === null || warning === null) return
    void attempt(
      () => call('saveSettings', { default_duration_months: Number(duration), default_fee: fee, expiry_warning_days: warning }),
      'Club defaults saved',
    )
  }

  return (
    <section className="section">
      <h2 className="section-title">Club defaults</h2>
      <form className="card form-grid" onSubmit={(event) => {
        event.preventDefault()
        save()
      }}>
        <Field label="Membership length" hint="Used for new members and renewals.">
          <select className="select" value={duration} onChange={event => setDuration(event.target.value)}>
            {DURATION_MONTH_OPTIONS.map(months => <option key={months} value={months}>{months} month{months === 1 ? '' : 's'}</option>)}
          </select>
        </Field>
        <Field label="Membership fee (₱)" error={fee === null ? 'Enter an amount of 0 or more' : undefined}>
          <input className="input" type="number" value={feeText} onChange={event => setFeeText(event.target.value)} />
        </Field>
        <Field label="Expiry warning (days)" hint="Members show as Expiring Soon this many days before expiry."
          error={warning === null ? 'Enter a number from 0 to 365' : undefined}>
          <input className="input" type="number" value={warningText} onChange={event => setWarningText(event.target.value)} />
        </Field>
        <div className="wide">
          <Button type="submit" variant="primary" disabled={fee === null || warning === null}>Save Defaults</Button>
        </div>
      </form>
    </section>
  )
}

function AdminAccount({ email: savedEmail }: { email: string }) {
  const [email, setEmail] = useState(savedEmail)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')

  const save = () => void attempt(
    () => call('changeAdmin', { email, currentPassword, newPassword }),
    'Admin login updated',
  ).then((ok) => {
    if (!ok) return
    setCurrentPassword('')
    setNewPassword('')
  })

  return (
    <section className="section">
      <h2 className="section-title">Admin login</h2>
      <form className="card form-grid" onSubmit={(event) => {
        event.preventDefault()
        save()
      }}>
        <Field label="Email" wide hint="Phones can sign in with this instead of pairing.">
          <input className="input" type="email" value={email} onChange={event => setEmail(event.target.value)} />
        </Field>
        <Field label="Current password">
          <input className="input" type="password" value={currentPassword} onChange={event => setCurrentPassword(event.target.value)} />
        </Field>
        <Field label="New password" hint="At least 8 characters. Enter the current one again to keep it.">
          <input className="input" type="password" value={newPassword} onChange={event => setNewPassword(event.target.value)} />
        </Field>
        <div className="wide">
          <Button type="submit" disabled={!currentPassword || newPassword.length < 8 || !email.trim()}>Update Login</Button>
        </div>
      </form>
    </section>
  )
}

const sizeLabel = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`)

function Backups() {
  const { data: backups = [] } = useApi('listBackups')

  const backupNow = () => void attempt(() => call('backupNow'), 'Backup saved')

  const restore = (file: string, created: string) => {
    const message = `Restore the backup from ${formatDateTime(created)}?\n\n`
      + 'Members and funds go back to that day. A backup of the current data is saved first, so this can be undone.\n'
      + 'Paired phones receive the restored data on their next sync.'
    if (!window.confirm(message)) return
    void attempt(() => call('restoreBackup', file), 'Backup restored')
  }

  return (
    <section className="section">
      <div className="section-head">
        <h2 className="section-title">Backups</h2>
        <div className="toolbar">
          <Button icon="folder" onClick={() => void call('openBackupFolder')}>Open Folder</Button>
          <Button icon="check" variant="primary" onClick={backupNow}>Back Up Now</Button>
        </div>
      </div>
      <p className="muted" style={{ margin: 0 }}>A backup is made every day this PC is on. The newest 14 are kept.</p>
      <div className="table-card">
        {backups.length === 0 ? (
          <EmptyState icon="folder" title="No backups yet" message="The first one is made automatically." />
        ) : (
          <table>
            <thead><tr><th>Made</th><th>Size</th><th><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {backups.map(backup => (
                <tr key={backup.file}>
                  <td className="num">{formatDateTime(backup.created_at)}</td>
                  <td className="num">{sizeLabel(backup.size)}</td>
                  <td className="actions">
                    <Button variant="ghost" icon="refresh" onClick={() => restore(backup.file, backup.created_at)}>Restore</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  )
}
