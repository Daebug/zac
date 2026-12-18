import { z } from 'zod'
import type { Member, Settings, Transaction } from '@shared/types'
import { DATE_RE, MAX_AMOUNT } from '@shared/utils'
import { currentRev, transaction, type Db } from './db'
import { getSettings, saveSettings, upsertMember, upsertTransaction } from './store'

// Server side of the phone's src/sync/sync.ts. One request pushes the phone's changed rows and pulls
// every row changed since the phone's cursor. The cursor (`server_time`) is this PC's revision counter as text.

const date = z.string().regex(DATE_RE)
const timestamp = z.iso.datetime()
// Generous limits: a phone row that fails validation would block that phone's sync
const text = z.string().max(10_000).nullable()
const amount = z.number().min(0).max(MAX_AMOUNT)

const memberSchema = z.object({
  id: z.uuid(),
  name: z.string().min(1).max(1000),
  contact: text,
  address: text,
  date_joined: date,
  fee: amount,
  expiry_date: date,
  notes: text,
  gender: text,
  birth_date: date.nullable(),
  category: text,
  created_at: timestamp,
  updated_at: timestamp,
  deleted_at: timestamp.nullable(),
})

const transactionSchema = z.object({
  id: z.uuid(),
  type: z.enum(['income', 'expense']),
  category: z.string().min(1).max(1000),
  description: z.string().min(1).max(10_000),
  amount,
  date,
  payment_mode: text,
  notes: text,
  member_id: z.string().nullable(),
  created_at: timestamp,
  updated_at: timestamp,
  deleted_at: timestamp.nullable(),
})

const settingsSchema = z.object({
  default_duration_months: z.number().int().min(1).max(120),
  default_fee: amount,
  expiry_warning_days: z.number().int().min(0).max(365),
  updated_at: timestamp,
})

export const syncRequestSchema = z.object({
  last_pulled_at: z.string().nullable(),
  changes: z.object({
    members: z.array(memberSchema),
    transactions: z.array(transactionSchema),
    // The phone sends its whole settings row; unknown keys are dropped
    settings: settingsSchema.nullable(),
  }),
})

export type SyncRequest = z.infer<typeof syncRequestSchema>

export interface SyncResponse {
  server_time: string
  members: Member[]
  transactions: Transaction[]
  settings: Settings | null
}

const MEMBER_FIELDS = Object.keys(memberSchema.shape).join(', ')
const TRANSACTION_FIELDS = Object.keys(transactionSchema.shape).join(', ')

// A pushed row wins unless this PC holds a newer edit of it (last write wins, by updated_at)
function pushWins(db: Db, table: 'members' | 'transactions', row: { id: string; updated_at: string }): boolean {
  const existing = db.prepare(`SELECT updated_at FROM ${table} WHERE id = ?`).get(row.id) as { updated_at: string } | undefined
  return !existing || row.updated_at >= existing.updated_at
}

// Rows changed after the cursor, plus pushed rows that lost, so the phone replaces its older copy
function pull<T>(db: Db, table: 'members' | 'transactions', fields: string, since: number, lost: string[]): T[] {
  const ids = lost.map(() => '?').join(', ')
  return db.prepare(`SELECT ${fields} FROM ${table} WHERE rev > ?${lost.length ? ` OR id IN (${ids})` : ''}`)
    .all(since, ...lost) as unknown as T[]
}

export function applySync(db: Db, request: SyncRequest): SyncResponse {
  // A missing or unreadable cursor (e.g. from another server) means "send everything"
  const since = Number(request.last_pulled_at) || 0

  return transaction(db, () => {
    const lostMembers: string[] = []
    for (const row of request.changes.members) {
      if (pushWins(db, 'members', row)) upsertMember(db, row)
      else lostMembers.push(row.id)
    }

    const lostTransactions: string[] = []
    for (const row of request.changes.transactions) {
      if (pushWins(db, 'transactions', row)) upsertTransaction(db, row)
      else lostTransactions.push(row.id)
    }

    let settingsLost = false
    const pushedSettings = request.changes.settings
    if (pushedSettings) {
      if (pushedSettings.updated_at >= getSettings(db).updated_at) saveSettings(db, pushedSettings, pushedSettings.updated_at)
      else settingsLost = true
    }
    const settingsRev = (db.prepare('SELECT rev FROM settings WHERE id = 1').get() as { rev: number }).rev

    return {
      server_time: String(currentRev(db)),
      members: pull<Member>(db, 'members', MEMBER_FIELDS, since, lostMembers),
      transactions: pull<Transaction>(db, 'transactions', TRANSACTION_FIELDS, since, lostTransactions),
      settings: settingsRev > since || settingsLost ? getSettings(db) : null,
    }
  })
}
