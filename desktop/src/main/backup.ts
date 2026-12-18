import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { Backup } from '@shared/types'
import { currentRev, openDb, setMeta, transaction, type Db } from './db'

const KEEP_BACKUPS = 14
const BACKUP_RE = /^zac-[\w-]+\.db$/

export function listBackups(dir: string): Backup[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter(file => BACKUP_RE.test(file))
    .map((file) => {
      const stat = statSync(join(dir, file))
      return { file, created_at: stat.mtime.toISOString(), size: stat.size }
    })
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
}

// Writes a consistent copy of the open database, then (with `prune`) keeps only the newest 14
export function backupNow(db: Db, dir: string, prune = true): Backup {
  mkdirSync(dir, { recursive: true })
  const file = `zac-${new Date().toISOString().replace(/[:.]/g, '-')}.db`
  db.prepare('VACUUM INTO ?').run(join(dir, file))
  if (prune) for (const old of listBackups(dir).slice(KEEP_BACKUPS)) rmSync(join(dir, old.file))
  return listBackups(dir).find(backup => backup.file === file)!
}

// Replaces the database with a backup and returns the reopened database. The caller must stop using `db`.
// Every row gets a revision above anything phones have seen, so each phone pulls the restored data on its next sync.
export function restoreBackup(db: Db, dbPath: string, dir: string, file: string): Db {
  if (!BACKUP_RE.test(file) || !existsSync(join(dir, file))) throw new Error('That backup no longer exists.')
  // A copy of the current data first, so a restore can itself be undone. No pruning: it could delete `file`.
  backupNow(db, dir, false)
  const previousRev = currentRev(db)
  db.close()
  for (const suffix of ['-wal', '-shm']) rmSync(dbPath + suffix, { force: true })
  copyFileSync(join(dir, file), dbPath)

  const restored = openDb(dbPath)
  transaction(restored, () => {
    const rev = Math.max(previousRev, currentRev(restored)) + 1
    setMeta(restored, 'rev', String(rev))
    for (const table of ['members', 'transactions', 'settings']) restored.prepare(`UPDATE ${table} SET rev = ?`).run(rev)
  })
  return restored
}
