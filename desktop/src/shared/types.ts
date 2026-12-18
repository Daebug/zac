// Mirrors the phone app's tables (zac/src/db/schema.ts). Dates are yyyy-MM-dd text, timestamps ISO text.

export interface Member {
  id: string
  name: string
  contact: string | null
  address: string | null
  date_joined: string
  fee: number
  expiry_date: string
  notes: string | null
  gender: string | null
  birth_date: string | null
  category: string | null
  created_at: string
  updated_at: string
  deleted_at: string | null
}

export type TransactionType = 'income' | 'expense'

export interface Transaction {
  id: string
  type: TransactionType
  category: string
  description: string
  amount: number
  date: string
  payment_mode: string | null
  notes: string | null
  member_id: string | null
  created_at: string
  updated_at: string
  deleted_at: string | null
}

export interface Settings {
  default_duration_months: number
  default_fee: number
  expiry_warning_days: number
  updated_at: string
}

export type MemberStatus = 'active' | 'expiring_soon' | 'expired'
export type MemberWithStatus = Member & { status: MemberStatus }

export const STATUS_LABEL: Record<MemberStatus, string> = {
  active: 'Active',
  expiring_soon: 'Expiring Soon',
  expired: 'Expired',
}

export const ARCHER_CATEGORIES = ['Barebow', 'Compound', 'Recurve'] as const
export const GENDERS = ['Male', 'Female', 'Other'] as const
export const MEMBERSHIP_FEE_CATEGORY = 'Membership Fee'
export const INCOME_CATEGORIES = [MEMBERSHIP_FEE_CATEGORY, 'Donation', 'Sponsorship', 'Event Income', 'Other'] as const
export const EXPENSE_CATEGORIES = ['Equipment', 'Venue / Facility', 'Event', 'Training', 'Admin', 'Supplies', 'Other'] as const
export const PAYMENT_MODES = ['Cash', 'GCash', 'Bank Transfer', 'Check', 'Others'] as const
export const DURATION_MONTH_OPTIONS = [1, 3, 6, 12] as const

// Form values; empty strings mean "not set"
export interface MemberInput {
  name: string
  contact: string
  address: string
  date_joined: string
  fee: number
  expiry_date: string
  notes: string
  gender: string
  birth_date: string
  category: string
}

export interface TransactionInput {
  type: TransactionType
  category: string
  description: string
  amount: number
  date: string
  payment_mode: string
  notes: string
}

export interface SettingsInput {
  default_duration_months: number
  default_fee: number
  expiry_warning_days: number
}

export interface Renewal {
  expiry_date: string
  amount: number
  date: string
  payment_mode: string
}

export interface Device {
  id: string
  name: string
  created_at: string
  last_seen_at: string
}

export interface Status {
  setupDone: boolean
  clubName: string
  adminEmail: string
  pcName: string
  // LAN addresses phones can use, e.g. 192.168.1.5:3001
  addresses: string[]
  serverError: string | null
  // When a phone last reached this PC; null means the firewall may be blocking it
  lastPhoneContact: string | null
}

export interface Pairing {
  code: string
  qr: string
  expiresAt: string
}

export interface Backup {
  file: string
  created_at: string
  size: number
}
