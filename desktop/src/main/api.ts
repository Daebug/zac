import { BrowserWindow, dialog, shell } from 'electron'
import { readFileSync, writeFileSync } from 'node:fs'
import QRCode from 'qrcode'
import type { Api } from '@shared/api'
import { checkLogin, listDevices, revokeDevice, setAdmin, type PairingCodes } from './auth'
import { backupNow, listBackups, restoreBackup } from './backup'
import { getMeta, setMeta, transaction, type Db } from './db'
import { fundsCsv, fundsHtml, importTemplateCsv, membersCsv, membersHtml, parseMembersCsv } from './io'
import { clubName, PORT } from './server'
import * as store from './store'

export interface AppContext {
  db: Db
  dbPath: string
  backupDir: string
  pairing: PairingCodes
  window: () => BrowserWindow | null
  lanAddresses: () => string[]
  pcName: () => string
  serverError: () => string | null
  lastPhoneContact: () => string | null
  // Tells the window to reload its data
  changed: () => void
}

type Handlers = { [K in keyof Api]: (...args: Parameters<Api[K]>) => ReturnType<Api[K]> | Promise<ReturnType<Api[K]>> }

const MIN_PASSWORD = 8

function checkPassword(password: string) {
  if (password.length < MIN_PASSWORD) throw new Error(`Use a password of at least ${MIN_PASSWORD} characters.`)
}

export function createApi(context: AppContext): Handlers {
  const db = () => context.db

  // Runs a write and refreshes the window
  const write = <T>(fn: () => T): T => {
    const result = fn()
    context.changed()
    return result
  }

  async function saveFile(defaultName: string, extension: 'csv' | 'pdf', contents: () => Promise<Buffer | string>) {
    const window = context.window()
    const options = {
      defaultPath: defaultName,
      filters: [extension === 'csv' ? { name: 'CSV spreadsheet', extensions: ['csv'] } : { name: 'PDF', extensions: ['pdf'] }],
    }
    const { canceled, filePath } = window ? await dialog.showSaveDialog(window, options) : await dialog.showSaveDialog(options)
    if (canceled || !filePath) return false
    writeFileSync(filePath, await contents())
    return true
  }

  // Excel reads a UTF-8 file correctly (ñ, é) only with this byte-order mark
  const csvFile = (text: string) => async () => `\uFEFF${text}`

  // Renders HTML in a hidden window and prints it to PDF, landscape US Letter like the phone
  const pdfFile = (html: string) => async () => {
    const printer = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } })
    try {
      await printer.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
      return await printer.webContents.printToPDF({ landscape: true, pageSize: 'Letter', printBackground: true })
    } finally {
      printer.destroy()
    }
  }

  // Keeps the order the window showed
  const pick = <T extends { id: string }>(rows: T[], ids: string[]) => {
    const byId = new Map(rows.map(row => [row.id, row]))
    return ids.map(id => byId.get(id)).filter((row): row is T => row !== undefined)
  }

  return {
    status: () => ({
      setupDone: getMeta(db(), 'admin_password_hash') !== null,
      clubName: clubName(db()),
      adminEmail: getMeta(db(), 'admin_email') ?? '',
      pcName: context.pcName(),
      addresses: context.lanAddresses(),
      serverError: context.serverError(),
      // Falls back to the last sync on record, which survives a restart
      lastPhoneContact: context.lastPhoneContact() ?? listDevices(db())[0]?.last_seen_at ?? null,
    }),

    setup: ({ clubName: name, email, password }) => write(() => {
      if (getMeta(db(), 'admin_password_hash') !== null) throw new Error('This PC is already set up.')
      if (!name.trim() || !email.trim()) throw new Error('Enter the club name and an email.')
      checkPassword(password)
      transaction(db(), () => {
        setMeta(db(), 'club_name', name.trim())
        setAdmin(db(), email, password)
      })
    }),

    changeAdmin: ({ email, currentPassword, newPassword }) => write(() => {
      const currentEmail = getMeta(db(), 'admin_email') ?? ''
      if (!checkLogin(db(), currentEmail, currentPassword)) throw new Error('The current password is wrong.')
      if (!email.trim()) throw new Error('Enter an email.')
      checkPassword(newPassword)
      setAdmin(db(), email, newPassword)
    }),

    listMembers: () => store.listMembers(db()),
    createMember: input => write(() => store.createMembers(db(), [input])),
    updateMember: ({ id, input }) => write(() => store.updateMember(db(), id, input)),
    deleteMember: id => write(() => store.deleteMember(db(), id)),
    renewMember: ({ id, renewal }) => write(() => store.renewMember(db(), id, renewal)),

    listTransactions: () => store.listTransactions(db()),
    createTransaction: input => write(() => store.createTransaction(db(), input)),
    updateTransaction: ({ id, input }) => write(() => store.updateTransaction(db(), id, input)),
    deleteTransaction: id => write(() => store.deleteTransaction(db(), id)),

    getSettings: () => store.getSettings(db()),
    saveSettings: input => write(() => transaction(db(), () => store.saveSettings(db(), input))),

    exportMembers: ({ ids, format }) => {
      const members = pick(store.listMembers(db()), ids)
      return format === 'csv'
        ? saveFile('zac-members.csv', 'csv', csvFile(membersCsv(members)))
        : saveFile('zac-members.pdf', 'pdf', pdfFile(membersHtml(members)))
    },
    exportFunds: ({ ids, format }) => {
      const transactions = pick(store.listTransactions(db()), ids)
      return format === 'csv'
        ? saveFile('zac-funds.csv', 'csv', csvFile(fundsCsv(transactions)))
        : saveFile('zac-funds.pdf', 'pdf', pdfFile(fundsHtml(transactions)))
    },
    saveImportTemplate: () => saveFile('zac-import-template.csv', 'csv', csvFile(importTemplateCsv())),
    importMembers: async () => {
      const window = context.window()
      const options = { properties: ['openFile' as const], filters: [{ name: 'CSV spreadsheet', extensions: ['csv'] }] }
      const { canceled, filePaths } = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options)
      if (canceled || !filePaths[0]) return null
      const rows = parseMembersCsv(readFileSync(filePaths[0], 'utf8'))
      write(() => store.createMembers(db(), rows))
      return rows.length
    },

    pairing: async (renew) => {
      if (renew) context.pairing.renew()
      const { code, expiresAt } = context.pairing.get()
      const host = context.lanAddresses()[0] ?? `localhost:${PORT}`
      return {
        code,
        qr: await QRCode.toDataURL(`zac://pair?host=${host}&code=${code}`, { margin: 1, width: 240 }),
        expiresAt: new Date(expiresAt).toISOString(),
      }
    },
    stopPairing: () => context.pairing.close(),
    listDevices: () => listDevices(db()),
    revokeDevice: id => write(() => revokeDevice(db(), id)),

    listBackups: () => listBackups(context.backupDir),
    backupNow: () => write(() => backupNow(db(), context.backupDir)),
    restoreBackup: file => write(() => {
      context.db = restoreBackup(db(), context.dbPath, context.backupDir, file)
    }),
    openBackupFolder: () => void shell.openPath(context.backupDir),
  }
}
