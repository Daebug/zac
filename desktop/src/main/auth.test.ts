import { describe, expect, it } from 'vitest'
import { checkLogin, issueToken, LoginLimiter, PairingCodes, setAdmin, verifyToken } from './auth'
import { openDb } from './db'

describe('PairingCodes', () => {
  it('accepts the live code exactly once', () => {
    const pairing = new PairingCodes()
    const { code } = pairing.get()
    expect(pairing.redeem(code)).toBe(true)
    expect(pairing.redeem(code)).toBe(false)
  })

  it('replaces the code after 5 wrong tries', () => {
    const pairing = new PairingCodes()
    const { code } = pairing.get()
    const wrong = code === '000000' ? '111111' : '000000'
    for (let i = 0; i < 5; i++) pairing.redeem(wrong)
    expect(pairing.redeem(code)).toBe(false)
  })

  it('rejects codes once expired or when pairing is closed', () => {
    let now = 0
    const pairing = new PairingCodes(() => now)
    const { code } = pairing.get()
    now = 5 * 60 * 1000
    expect(pairing.redeem(code)).toBe(false)

    const fresh = pairing.get().code
    pairing.close()
    expect(pairing.redeem(fresh)).toBe(false)
  })
})

describe('tokens and login', () => {
  it('checks the admin email case-insensitively and the password exactly', () => {
    const db = openDb(':memory:')
    setAdmin(db, 'Coach@Example.com', 'secret-pass')
    expect(checkLogin(db, ' coach@example.com ', 'secret-pass')).toBe(true)
    expect(checkLogin(db, 'coach@example.com', 'Secret-pass')).toBe(false)
  })

  it('accepts an issued token and drops it after 30 idle days', () => {
    const db = openDb(':memory:')
    const token = issueToken(db, 'Pixel 8')
    expect(verifyToken(db, token)).toBe(true)
    expect(verifyToken(db, 'not-a-token')).toBe(false)
    expect(verifyToken(db, token, Date.now() + 31 * 24 * 60 * 60 * 1000)).toBe(false)
    expect(verifyToken(db, token)).toBe(false)
  })

  it('locks an address after 10 wrong passwords', () => {
    let now = 0
    const limiter = new LoginLimiter(() => now)
    for (let i = 0; i < 10; i++) limiter.record('10.0.0.2', false)
    expect(limiter.isLocked('10.0.0.2')).toBe(true)
    now = 5 * 60 * 1000 + 1
    expect(limiter.isLocked('10.0.0.2')).toBe(false)
  })
})
