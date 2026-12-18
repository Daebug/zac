import { useEffect, useState } from 'react'
import type { Pairing, Status } from '@shared/types'
import { formatDateTime } from '@shared/utils'
import { call, useApi } from '../api'
import { attempt, Badge, Button, EmptyState, IconButton } from '../ui'

// Picks up a fresh code after one is used, mistyped 5 times or expired
const PAIRING_REFRESH_MS = 3000

export function PhonesPage({ status }: { status: Status }) {
  const { data: devices = [] } = useApi('listDevices')
  const [pairing, setPairing] = useState<Pairing | null>(null)
  const [now, setNow] = useState(Date.now)

  // Pairing is open only while this page is showing
  useEffect(() => {
    const refresh = () => {
      call('pairing').then(setPairing, () => setPairing(null))
      setNow(Date.now())
    }
    refresh()
    const timer = setInterval(refresh, PAIRING_REFRESH_MS)
    return () => {
      clearInterval(timer)
      void call('stopPairing')
    }
  }, [])

  const minutesLeft = pairing ? Math.max(1, Math.ceil((Date.parse(pairing.expiresAt) - now) / 60_000)) : 0

  const revoke = (id: string, name: string) => {
    if (!window.confirm(`Remove ${name}? It stops syncing until it pairs again. Its data stays on the phone.`)) return
    void attempt(() => call('revokeDevice', id), `${name} removed`)
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">Phones</h1>
      </div>

      {status.serverError ? <p className="problem">{status.serverError}</p> : null}

      <section className="card pair">
        {pairing ? <img className="pair-qr" src={pairing.qr} alt="Pairing QR code" /> : <div className="pair-qr" />}
        <div className="section">
          <h2 className="section-title">Pair a phone</h2>
          <ol className="steps">
            <li>Connect the phone to the <strong>same Wi-Fi</strong> as this PC.</li>
            <li>In ZAC on the phone, open <strong>Settings › Sync</strong>.</li>
            <li>Tap <strong>Scan QR Code</strong>, or tap <strong>Find my PC</strong> and type this code:</li>
          </ol>
          <div className="pair-code num" aria-live="polite">{pairing?.code ?? '······'}</div>
          <div className="toolbar">
            <span className="muted">Changes in {minutesLeft} min, after each use, and after 5 wrong tries.</span>
            <Button icon="refresh" variant="ghost" onClick={() => void call('pairing', true).then(setPairing)}>New code</Button>
          </div>
          <div className="address-list">
            <span className="muted">This PC:</span>
            {status.addresses.length > 0
              ? status.addresses.map(address => <Badge key={address} label={address} tone="neutral" />)
              : <span className="problem">Not connected to a network</span>}
          </div>
          {!status.lastPhoneContact && !status.serverError ? (
            <p className="field-hint" style={{ margin: 0 }}>
              If the phone cannot find this PC, allow ZAC Desktop through Windows Firewall on private networks
              (Windows Security › Firewall › Allow an app), then search again.
            </p>
          ) : null}
        </div>
      </section>

      <section className="section">
        <h2 className="section-title">Paired phones</h2>
        <div className="table-card">
          {devices.length === 0 ? (
            <EmptyState icon="phone" title="No phones yet" message="Phones show here once they pair or sign in." />
          ) : (
            <table>
              <thead><tr><th>Phone</th><th>Paired</th><th>Last sync</th><th><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>
                {devices.map(device => (
                  <tr key={device.id}>
                    <td className="cell-title">{device.name}</td>
                    <td className="num">{formatDateTime(device.created_at)}</td>
                    <td className="num">{formatDateTime(device.last_seen_at)}</td>
                    <td className="actions">
                      <IconButton icon="trash" label={`Remove ${device.name}`} danger onClick={() => revoke(device.id, device.name)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  )
}
