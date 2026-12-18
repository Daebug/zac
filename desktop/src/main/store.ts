import { randomUUID } from 'node:crypto'
import {
  MEMBERSHIP_FEE_CATEGORY,
  type Member, type MemberInput, type MemberWithStatus, type Renewal, type Settings, type SettingsInput, type Transaction,
  type TransactionInput,
} from '@shared/types'
import { getMemberStatus, nowIso } from '@shared/utils'
import { nextRev, transaction, type Db } from './db'

// Same domain rules as the phone's src/data/. Deletes are soft (deleted_at), so phones learn about them on sync.

const toNull = (text: string) => text.trim() || null

const MEMBER_COLUMNS = [
  'id', 'name', 'contact', 'address', 'date_joined', 'fee', 'expiry_date', 'notes', 'gender', 'birth_date', 'category',
  'created_at', 'updated_at', 'deleted_at',
] as const
const TRANSACTION_COLUMNS = [
  'id', 'type', 'category', 'description', 'amount', 'date', 'payment_mode', 'notes', 'member_id',
  'created_at', 'updated_at', 'deleted_at',
] as const

// Inserts or replaces a whole row, stamped with a new revision
function upsert(db: Db, table: 'members' | 'transactions', columns: readonly string[], row: Record<string, unknown>) {
  const names = [...columns, 'rev']
  const values = [...columns.map(column => row[column] ?? null), nextRev(db)]
  db.prepare(
    `INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})
     ON CONFLICT (id) DO UPDATE SET ${names.filter(n => n !== 'id').map(n => `${n} = excluded.${n}`).join(', ')}`,
  ).run(...(values as (string | number | null)[]))
}

export const upsertMember = (db: Db, row: Member) => upsert(db, 'members', MEMBER_COLUMNS, { ...row })
export const upsertTransaction = (db: Db, row: Transaction) => upsert(db, 'transactions', TRANSACTION_COLUMNS, { ...row })

export function getMember(db: Db, id: string): Member | undefined {
  return db.prepare(`SELECT ${MEMBER_COLUMNS.join(', ')} FROM members WHERE id = ? AND deleted_at IS NULL`).get(id) as
    Member | undefined
}

function getTransaction(db: Db, id: string): Transaction | undefined {
  return db.prepare(`SELECT ${TRANSACTION_COLUMNS.join(', ')} FROM transactions WHERE id = ? AND deleted_at IS NULL`)
    .get(id) as Transaction | undefined
}

// ── Members ─────────────────────────────────────────────────────────────────

function memberColumns(input: MemberInput) {
  return {
    name: input.name.trim(),
    contact: toNull(input.contact),
    address: toNull(input.address),
    date_joined: input.date_joined,
    fee: input.fee,
    expiry_date: input.expiry_date,
    notes: toNull(input.notes),
    gender: toNull(input.gender),
    birth_date: toNull(input.birth_date),
    category: toNull(input.category),
  }
}

export function listMembers(db: Db): MemberWithStatus[] {
  const { expiry_warning_days } = getSettings(db)
  const rows = db.prepare(`SELECT ${MEMBER_COLUMNS.join(', ')} FROM members WHERE deleted_at IS NULL ORDER BY name`)
    .all() as unknown as Member[]
  return rows.map(member => ({ ...member, status: getMemberStatus(member.expiry_date, expiry_warning_days) }))
}

// Builds a membership fee income row linked to the paying member
function membershipPayment(
  member: { id: string; name: string },
  payment: { label: string; amount: number; date: string; payment_mode?: string },
): Transaction {
  const now = nowIso()
  return {
    id: randomUUID(),
    type: 'income',
    category: MEMBERSHIP_FEE_CATEGORY,
    description: `${payment.label} – ${member.name}`,
    amount: payment.amount,
    date: payment.date,
    payment_mode: payment.payment_mode ? toNull(payment.payment_mode) : null,
    notes: null,
    member_id: member.id,
    created_at: now,
    updated_at: now,
    deleted_at: null,
  }
}

// Adds members and, for each one with a fee, the linked membership fee income
export function createMembers(db: Db, inputs: MemberInput[]) {
  transaction(db, () => {
    for (const input of inputs) {
      const now = nowIso()
      const member: Member = { ...memberColumns(input), id: randomUUID(), created_at: now, updated_at: now, deleted_at: null }
      upsertMember(db, member)
      if (member.fee > 0) {
        upsertTransaction(db, membershipPayment(member, { label: 'Membership fee', amount: member.fee, date: member.date_joined }))
      }
    }
  })
}

export function updateMember(db: Db, id: string, input: MemberInput) {
  transaction(db, () => {
    const member = getMember(db, id)
    if (!member) throw new Error('This member was removed.')
    upsertMember(db, { ...member, ...memberColumns(input), updated_at: nowIso() })
  })
}

// Past payments stay in Funds; only the member is removed
export function deleteMember(db: Db, id: string) {
  transaction(db, () => {
    const member = getMember(db, id)
    if (!member) return
    const now = nowIso()
    upsertMember(db, { ...member, deleted_at: now, updated_at: now })
  })
}

// Extends the membership and records the payment in one step
export function renewMember(db: Db, id: string, renewal: Renewal) {
  transaction(db, () => {
    const member = getMember(db, id)
    if (!member) throw new Error('This member was removed.')
    upsertMember(db, { ...member, expiry_date: renewal.expiry_date, updated_at: nowIso() })
    if (renewal.amount > 0) upsertTransaction(db, membershipPayment(member, { label: 'Membership renewal', ...renewal }))
  })
}

// ── Transactions ────────────────────────────────────────────────────────────

function transactionColumns(input: TransactionInput) {
  return {
    type: input.type,
    category: input.category,
    description: input.description.trim(),
    amount: input.amount,
    date: input.date,
    payment_mode: toNull(input.payment_mode),
    notes: toNull(input.notes),
  }
}

export function listTransactions(db: Db): Transaction[] {
  return db.prepare(
    `SELECT ${TRANSACTION_COLUMNS.join(', ')} FROM transactions WHERE deleted_at IS NULL ORDER BY date DESC, created_at DESC`,
  ).all() as unknown as Transaction[]
}

export function createTransaction(db: Db, input: TransactionInput) {
  const now = nowIso()
  transaction(db, () => upsertTransaction(db, {
    ...transactionColumns(input), id: randomUUID(), member_id: null, created_at: now, updated_at: now, deleted_at: null,
  }))
}

export function updateTransaction(db: Db, id: string, input: TransactionInput) {
  transaction(db, () => {
    const existing = getTransaction(db, id)
    if (!existing) throw new Error('This transaction was removed.')
    upsertTransaction(db, { ...existing, ...transactionColumns(input), updated_at: nowIso() })
  })
}

export function deleteTransaction(db: Db, id: string) {
  transaction(db, () => {
    const existing = getTransaction(db, id)
    if (!existing) return
    const now = nowIso()
    upsertTransaction(db, { ...existing, deleted_at: now, updated_at: now })
  })
}

// ── Settings ────────────────────────────────────────────────────────────────

export function getSettings(db: Db): Settings {
  return db.prepare(
    'SELECT default_duration_months, default_fee, expiry_warning_days, updated_at FROM settings WHERE id = 1',
  ).get() as unknown as Settings
}

export function saveSettings(db: Db, input: SettingsInput, updatedAt = nowIso()) {
  db.prepare(
    `UPDATE settings SET default_duration_months = ?, default_fee = ?, expiry_warning_days = ?, updated_at = ?, rev = ?
     WHERE id = 1`,
  ).run(input.default_duration_months, input.default_fee, input.expiry_warning_days, updatedAt, nextRev(db))
}
