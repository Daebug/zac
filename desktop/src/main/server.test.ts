import { randomUUID } from 'node:crypto'
import type { AddressInfo } from 'node:net'
import { afterAll, afterEach, describe, expect, it } from 'vitest'
import { PairingCodes, setAdmin } from './auth'
import { openDb } from './db'
import { startServer } from './server'

// Talks to the server over HTTP the way the phone's src/sync/sync.ts does
describe('phone API', () => {
  const db = openDb(':memory:')
  const pairing = new PairingCodes()
  setAdmin(db, 'coach@example.com', 'secret-pass')
  const server = startServer({ db: () => db, pairing, name: () => 'Club PC', version: '1.0.0', onPhoneContact: () => {} }, 0)
  afterEach(() => pairing.close())
  afterAll(() => { server.close() })

  const url = async (path: string) => {
    if (!server.listening) await new Promise(resolve => server.once('listening', resolve))
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`
  }
  const post = async (path: string, body: unknown, token?: string) => {
    const response = await fetch(await url(path), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    })
    return { status: response.status, data: await response.json() }
  }

  it('answers discovery', async () => {
    const response = await fetch(await url('/zac/hello'))
    expect(await response.json()).toMatchObject({ app: 'zac', name: 'Club PC' })
  })

  it('pairs with the code, then syncs a member', async () => {
    const { code } = pairing.get()
    const paired = await post('/auth/pair', { code, device_name: 'Pixel 8' })
    expect(paired).toMatchObject({ status: 200, data: { account: 'Club PC' } })

    const now = new Date().toISOString()
    const member = {
      id: randomUUID(), name: 'Ana', contact: null, address: null, date_joined: '2026-01-01', fee: 500,
      expiry_date: '2027-01-01', notes: null, gender: null, birth_date: null, category: null,
      created_at: now, updated_at: now, deleted_at: null,
    }
    const synced = await post('/zac/sync', {
      last_pulled_at: null,
      changes: { members: [member], transactions: [], settings: null },
    }, paired.data.token)
    expect(synced.status).toBe(200)
    expect(synced.data.members).toEqual([member])
  })

  it('refuses a wrong pairing code and an unknown token', async () => {
    pairing.get()
    expect((await post('/auth/pair', { code: 'abc' })).status).toBe(401)
    const sync = await post('/zac/sync', { last_pulled_at: null, changes: { members: [], transactions: [], settings: null } }, 'nope')
    expect(sync.status).toBe(401)
  })

  it('signs in with the admin email and password', async () => {
    expect((await post('/auth/login', { email: 'coach@example.com', password: 'wrong' })).status).toBe(401)
    const ok = await post('/auth/login', { email: 'Coach@example.com', password: 'secret-pass' })
    expect(ok).toMatchObject({ status: 200, data: { account: 'Coach@example.com' } })
  })

  it('rejects malformed sync data with a readable error', async () => {
    const { data: { token } } = await post('/auth/login', { email: 'coach@example.com', password: 'secret-pass' })
    const bad = await post('/zac/sync', { last_pulled_at: null, changes: { members: [{ id: 'x' }], transactions: [], settings: null } }, token)
    expect(bad.status).toBe(400)
    expect(bad.data.error).toMatch(/cannot read/)
  })
})
