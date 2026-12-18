import { createHash, randomBytes, randomInt, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto'
import type { Device } from '@shared/types'
import { nowIso } from '@shared/utils'
import { getMeta, setMeta, type Db } from './db'

const DAY_MS = 24 * 60 * 60 * 1000
// A phone that has not synced for this long must sign in or pair again
const TOKEN_IDLE_MS = 30 * DAY_MS
const PAIRING_CODE_MS = 5 * 60 * 1000
const PAIRING_ATTEMPTS = 5
const LOGIN_ATTEMPTS = 10
const LOGIN_LOCK_MS = 5 * 60 * 1000

// ── Admin password ──────────────────────────────────────────────────────────

export function hashPassword(password: string): string {
  const salt = randomBytes(16)
  return `scrypt:${salt.toString('hex')}:${scryptSync(password, salt, 64).toString('hex')}`
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, salt, key] = stored.split(':')
  if (scheme !== 'scrypt' || !salt || !key) return false
  const expected = Buffer.from(key, 'hex')
  return timingSafeEqual(scryptSync(password, Buffer.from(salt, 'hex'), expected.length), expected)
}

const normalizeEmail = (email: string) => email.trim().toLowerCase()

export function setAdmin(db: Db, email: string, password: string) {
  setMeta(db, 'admin_email', normalizeEmail(email))
  setMeta(db, 'admin_password_hash', hashPassword(password))
}

export function checkLogin(db: Db, email: string, password: string): boolean {
  const hash = getMeta(db, 'admin_password_hash')
  return hash !== null && normalizeEmail(email) === getMeta(db, 'admin_email') && verifyPassword(password, hash)
}

// ── Phone tokens ────────────────────────────────────────────────────────────

// Only a hash is stored, so a copied database file holds no usable tokens
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')

export function issueToken(db: Db, deviceName: string): string {
  const token = randomBytes(32).toString('base64url')
  const now = nowIso()
  db.prepare('INSERT INTO devices (id, name, token_hash, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?)')
    .run(randomUUID(), deviceName.trim().slice(0, 100) || 'Phone', hashToken(token), now, now)
  return token
}

// True for a known, unexpired token; each use keeps it alive for another 30 days
export function verifyToken(db: Db, token: string, now = Date.now()): boolean {
  const device = db.prepare('SELECT id, last_seen_at FROM devices WHERE token_hash = ?').get(hashToken(token)) as
    { id: string; last_seen_at: string } | undefined
  if (!device) return false
  if (now - Date.parse(device.last_seen_at) > TOKEN_IDLE_MS) {
    db.prepare('DELETE FROM devices WHERE id = ?').run(device.id)
    return false
  }
  db.prepare('UPDATE devices SET last_seen_at = ? WHERE id = ?').run(new Date(now).toISOString(), device.id)
  return true
}

export function listDevices(db: Db): Device[] {
  return db.prepare('SELECT id, name, created_at, last_seen_at FROM devices ORDER BY last_seen_at DESC').all() as
    unknown as Device[]
}

export function revokeDevice(db: Db, id: string) {
  db.prepare('DELETE FROM devices WHERE id = ?').run(id)
}

// ── Pairing codes ───────────────────────────────────────────────────────────

// A 6-digit code exists only while the Phones page is open. It lasts 5 minutes, works once,
// and is replaced after 5 wrong tries, so guessing it is impractical.
export class PairingCodes {
  private open = false
  private current: { code: string; expiresAt: number; attempts: number } | null = null

  constructor(private readonly now: () => number = Date.now) {}

  // Opens pairing and returns the live code, replacing it if it expired or was used
  get(): { code: string; expiresAt: number } {
    this.open = true
    if (!this.current || this.current.expiresAt <= this.now()) this.renew()
    const { code, expiresAt } = this.current!
    return { code, expiresAt }
  }

  renew() {
    this.current = {
      code: String(randomInt(0, 1_000_000)).padStart(6, '0'),
      expiresAt: this.now() + PAIRING_CODE_MS,
      attempts: 0,
    }
  }

  close() {
    this.open = false
    this.current = null
  }

  // True exactly once, for the live code
  redeem(code: string): boolean {
    const current = this.current
    if (!this.open || !current || current.expiresAt <= this.now()) return false
    if (code === current.code) {
      this.renew()
      return true
    }
    current.attempts++
    if (current.attempts >= PAIRING_ATTEMPTS) this.renew()
    return false
  }
}

// ── Login lockout ───────────────────────────────────────────────────────────

// Locks an address out for 5 minutes after 10 wrong passwords in a row
export class LoginLimiter {
  private failures = new Map<string, { count: number; lockedUntil: number }>()

  constructor(private readonly now: () => number = Date.now) {}

  isLocked(address: string): boolean {
    return (this.failures.get(address)?.lockedUntil ?? 0) > this.now()
  }

  record(address: string, ok: boolean) {
    if (ok) {
      this.failures.delete(address)
      return
    }
    const entry = this.failures.get(address) ?? { count: 0, lockedUntil: 0 }
    entry.count++
    if (entry.count >= LOGIN_ATTEMPTS) {
      entry.count = 0
      entry.lockedUntil = this.now() + LOGIN_LOCK_MS
    }
    this.failures.set(address, entry)
  }
}
