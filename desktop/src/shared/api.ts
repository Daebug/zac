import type {
  Backup, Device, MemberInput, MemberWithStatus, Pairing, Renewal, Settings, SettingsInput, Status, Transaction,
  TransactionInput,
} from './types'

// Everything the window can ask the main process to do, over one IPC channel.
// The window never talks to the network server; that is only for phones.
export interface Api {
  status(): Status
  setup(args: { clubName: string; email: string; password: string }): void
  changeAdmin(args: { email: string; currentPassword: string; newPassword: string }): void

  listMembers(): MemberWithStatus[]
  createMember(input: MemberInput): void
  updateMember(args: { id: string; input: MemberInput }): void
  deleteMember(id: string): void
  renewMember(args: { id: string; renewal: Renewal }): void

  listTransactions(): Transaction[]
  createTransaction(input: TransactionInput): void
  updateTransaction(args: { id: string; input: TransactionInput }): void
  deleteTransaction(id: string): void

  getSettings(): Settings
  saveSettings(input: SettingsInput): void

  // Resolve to false when the user cancels the file dialog
  exportMembers(args: { ids: string[]; format: 'csv' | 'pdf' }): boolean
  exportFunds(args: { ids: string[]; format: 'csv' | 'pdf' }): boolean
  saveImportTemplate(): boolean
  // Number of members added, or null when cancelled
  importMembers(): number | null

  // Opens pairing and returns the live code; `renew` replaces it first
  pairing(renew?: boolean): Pairing
  stopPairing(): void
  listDevices(): Device[]
  revokeDevice(id: string): void

  listBackups(): Backup[]
  backupNow(): Backup
  restoreBackup(file: string): void
  openBackupFolder(): void
}

export type ApiMethod = keyof Api
export const IPC_CHANNEL = 'zac'
