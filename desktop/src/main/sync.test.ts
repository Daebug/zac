import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import type { Member } from '@shared/types'
import { openDb } from './db'
import { getSettings, listMembers, updateMember } from './store'
import { applySync, type SyncRequest } from './sync'

const OLD = '2026-01-01T00:00:00.000Z'
const NEW = '2026-06-01T00:00:00.000Z'

function member(overrides: Partial<Member> = {}): Member {
  return {
    id: randomUUID(), name: 'Ana Cruz', contact: null, address: null, date_joined: '2026-01-01', fee: 500,
    expiry_date: '2027-01-01', notes: null, gender: null, birth_date: null, category: 'Recurve',
    created_at: OLD, updated_at: OLD, deleted_at: null, ...overrides,
  }
}

function push(members: Member[], last_pulled_at: string | null = null, settings: SyncRequest['changes']['settings'] = null) {
  return { last_pulled_at, changes: { members, transactions: [], settings } }
}

describe('applySync', () => {
  it('stores every row a phone pushes on its first sync and returns them', () => {
    const db = openDb(':memory:')
    const rows = [member(), member({ name: 'Ben' })]
    const response = applySync(db, push(rows))
    expect(listMembers(db).map(m => m.name).sort()).toEqual(['Ana Cruz', 'Ben'])
    expect(response.members).toHaveLength(2)
    expect(Number(response.server_time)).toBeGreaterThan(0)
  })

  it('returns only rows changed after the cursor', () => {
    const db = openDb(':memory:')
    const first = applySync(db, push([member()]))
    const second = applySync(db, push([], first.server_time))
    expect(second.members).toEqual([])
    expect(second.server_time).toBe(first.server_time)
  })

  it('keeps the PC copy when it is newer and sends it back to the phone', () => {
    const db = openDb(':memory:')
    const row = member()
    applySync(db, push([row]))
    updateMember(db, row.id, { ...row, name: 'Edited on PC', contact: '', address: '', notes: '', gender: '', birth_date: '', category: 'Recurve' })
    const cursor = applySync(db, push([])).server_time

    const response = applySync(db, push([{ ...row, name: 'Older phone edit', updated_at: OLD }], cursor))
    expect(listMembers(db)[0].name).toBe('Edited on PC')
    expect(response.members.map(m => m.name)).toEqual(['Edited on PC'])
  })

  it('applies a newer phone edit over the PC copy', () => {
    const db = openDb(':memory:')
    const row = member()
    applySync(db, push([row]))
    applySync(db, push([{ ...row, name: 'Newer phone edit', updated_at: NEW }]))
    expect(listMembers(db)[0].name).toBe('Newer phone edit')
  })

  it('keeps deletions as tombstones so other phones learn about them', () => {
    const db = openDb(':memory:')
    const row = member()
    const first = applySync(db, push([row]))
    applySync(db, push([{ ...row, deleted_at: NEW, updated_at: NEW }]))
    expect(listMembers(db)).toEqual([])
    const otherPhone = applySync(db, push([], first.server_time))
    expect(otherPhone.members[0].deleted_at).toBe(NEW)
  })

  it('lets the first phone keep its own settings on a fresh PC', () => {
    const db = openDb(':memory:')
    const settings = { default_duration_months: 6, default_fee: 800, expiry_warning_days: 14, updated_at: '1970-01-01T00:00:00.000Z' }
    applySync(db, push([], null, settings))
    expect(getSettings(db)).toMatchObject({ default_duration_months: 6, default_fee: 800, expiry_warning_days: 14 })
  })

  it('treats a cursor from another server as a full pull', () => {
    const db = openDb(':memory:')
    applySync(db, push([member()]))
    expect(applySync(db, push([], '2026-05-01T00:00:00.000Z')).members).toHaveLength(1)
  })
})
