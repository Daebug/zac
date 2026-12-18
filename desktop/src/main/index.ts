import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import { hostname, networkInterfaces } from 'node:os'
import { join } from 'node:path'
import { IPC_CHANNEL, type ApiMethod } from '@shared/api'
import { nowIso } from '@shared/utils'
import { createApi, type AppContext } from './api'
import { PairingCodes } from './auth'
import { backupNow, listBackups } from './backup'
import { openDb } from './db'
import { clubName, PORT, startServer } from './server'

const HOUR_MS = 60 * 60 * 1000
const BACKUP_EVERY_MS = 24 * HOUR_MS
const CHANGED_EVENT = 'zac:changed'

let mainWindow: BrowserWindow | null = null
let serverError: string | null = null
let lastPhoneContact: string | null = null

// Home Wi-Fi ranges first, so the QR code carries the address a phone can reach
// rather than one from a VPN or virtual machine adapter
function lanAddresses(): string[] {
  const rank = (ip: string) => (ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : 2)
  return Object.values(networkInterfaces())
    .flat()
    .filter(info => info !== undefined && info.family === 'IPv4' && !info.internal && !info.address.startsWith('169.254.'))
    .map(info => info!.address)
    .sort((a, b) => rank(a) - rank(b))
    .map(ip => `${ip}:${PORT}`)
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    title: 'ZAC Desktop',
    backgroundColor: '#FAF7F2',
    autoHideMenuBar: true,
    webPreferences: { preload: join(__dirname, '../preload/index.js'), sandbox: true, contextIsolation: true },
  })
  // The window only ever shows this app's own pages
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  mainWindow.webContents.on('will-navigate', event => event.preventDefault())
  mainWindow.on('closed', () => { mainWindow = null })

  if (process.env.ELECTRON_RENDERER_URL) void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
}

function start() {
  const userData = app.getPath('userData')
  const context: AppContext = {
    db: openDb(join(userData, 'zac.db')),
    dbPath: join(userData, 'zac.db'),
    backupDir: join(userData, 'backups'),
    pairing: new PairingCodes(),
    window: () => mainWindow,
    lanAddresses,
    pcName: hostname,
    serverError: () => serverError,
    lastPhoneContact: () => lastPhoneContact,
    changed: () => mainWindow?.webContents.send(CHANGED_EVENT),
  }

  // Daily backup, checked at launch and hourly so a PC that is rarely left on still gets one
  const backupIfDue = () => {
    const newest = listBackups(context.backupDir)[0]
    if (newest && Date.now() - Date.parse(newest.created_at) < BACKUP_EVERY_MS) return
    try {
      backupNow(context.db, context.backupDir)
    } catch (error) {
      console.error('Backup failed', error)
    }
  }
  backupIfDue()
  setInterval(backupIfDue, HOUR_MS)

  const server = startServer({
    db: () => context.db,
    pairing: context.pairing,
    name: () => `${clubName(context.db)} · ${hostname()}`,
    version: app.getVersion(),
    onPhoneContact: () => {
      lastPhoneContact = nowIso()
      context.changed()
    },
  })
  server.on('error', (error: NodeJS.ErrnoException) => {
    serverError = error.code === 'EADDRINUSE'
      ? `Port ${PORT} is used by another program, so phones cannot connect. Close that program and restart ZAC Desktop.`
      : `Phones cannot connect: ${error.message}`
    context.changed()
  })

  const api = createApi(context)
  ipcMain.handle(IPC_CHANNEL, (event, method: ApiMethod, arg: unknown) => {
    if (event.sender !== mainWindow?.webContents) throw new Error('Unknown sender')
    const handler = api[method] as ((arg: unknown) => unknown) | undefined
    if (!handler) throw new Error(`Unknown action: ${method}`)
    return handler(arg)
  })

  createWindow()
}

// Two copies would fight over the database and port 3001, so a second launch focuses the first
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow?.isMinimized()) mainWindow.restore()
    mainWindow?.focus()
  })
  app.whenReady().then(start).catch((error: unknown) => {
    dialog.showErrorBox('ZAC Desktop could not start', error instanceof Error ? error.message : String(error))
    app.quit()
  })
  app.on('window-all-closed', () => app.quit())
}
