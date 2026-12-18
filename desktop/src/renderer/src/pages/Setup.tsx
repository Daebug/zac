import { useState } from 'react'
import { call } from '../api'
import { attempt, Button, Field } from '../ui'

// First run: names the club and creates the admin login phones can also use
export function SetupPage() {
  const [clubName, setClubName] = useState('Zamboanga Archery Club')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<string | null>(null)

  const submit = () => {
    if (password !== confirm) {
      setError('The passwords do not match.')
      return
    }
    setError(null)
    void attempt(() => call('setup', { clubName, email, password }))
  }

  return (
    <div className="setup">
      <form className="card" onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}>
        <div>
          <h1 className="page-title">Set up ZAC Desktop</h1>
          <p className="muted">
            This PC keeps the club's main copy of members and funds. Phones pair with it over your Wi-Fi.
          </p>
        </div>
        <Field label="Club name" required>
          <input className="input" value={clubName} onChange={event => setClubName(event.target.value)} />
        </Field>
        <Field label="Admin email" required hint="Used to sign in from a phone if you do not pair with a code.">
          <input className="input" type="email" value={email} onChange={event => setEmail(event.target.value)} />
        </Field>
        <Field label="Password" required hint="At least 8 characters.">
          <input className="input" type="password" value={password} onChange={event => setPassword(event.target.value)} />
        </Field>
        <Field label="Confirm password" required error={error ?? undefined}>
          <input className="input" type="password" value={confirm} onChange={event => setConfirm(event.target.value)} />
        </Field>
        <Button type="submit" variant="primary" disabled={!clubName.trim() || !email.trim() || password.length < 8}>
          Start
        </Button>
      </form>
    </div>
  )
}
