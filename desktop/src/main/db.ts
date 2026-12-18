import { DatabaseSync } from 'node:sqlite'

export type Db = DatabaseSync

// Append-only: each entry upgrades the file by one version (tracked in PRAGMA user_version).
// Never edit or reorder an entry that has shipped; add a new one instead.
const MIGRATIONS = [
  `
  CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  INSERT INTO meta (key, value) VALUES ('rev', '0');

  CREATE TABLE members (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    contact TEXT,
    address TEXT,
    date_joined TEXT NOT NULL,
    fee REAL NOT NULL,
    expiry_date TEXT NOT NULL,
    notes TEXT,
    gender TEXT,
    birth_date TEXT,
    category TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    rev INTEGER NOT NULL
  );
  CREATE INDEX members_rev ON members (rev);

  CREATE TABLE transactions (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL CHECK (type IN ('income', 'expense')),
    category TEXT NOT NULL,
    description TEXT NOT NULL,
    amount REAL NOT NULL,
    date TEXT NOT NULL,
    payment_mode TEXT,
    notes TEXT,
    member_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    rev INTEGER NOT NULL
  );
  CREATE INDEX transactions_rev ON transactions (rev);

  -- The epoch timestamp lets the first phone to sync keep its own settings
  CREATE TABLE settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    default_duration_months INTEGER NOT NULL DEFAULT 12,
    default_fee REAL NOT NULL DEFAULT 500,
    expiry_warning_days INTEGER NOT NULL DEFAULT 30,
    updated_at TEXT NOT NULL DEFAULT '1970-01-01T00:00:00.000Z',
    rev INTEGER NOT NULL DEFAULT 0
  );
  INSERT INTO settings (id) VALUES (1);

  CREATE TABLE devices (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL
  );
  `,
]

export function openDb(path: string): Db {
  const db = new DatabaseSync(path)
  db.exec('PRAGMA journal_mode = WAL')
  migrate(db)
  return db
}

function migrate(db: Db) {
  const { user_version } = db.prepare('PRAGMA user_version').get() as { user_version: number }
  for (let version = user_version; version < MIGRATIONS.length; version++) {
    transaction(db, () => {
      db.exec(MIGRATIONS[version])
      db.exec(`PRAGMA user_version = ${version + 1}`)
    })
  }
}

// Runs `fn` atomically; any throw rolls everything back
export function transaction<T>(db: Db, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = fn()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

export function getMeta(db: Db, key: string): string | null {
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as { value: string } | undefined
  return row?.value ?? null
}

export function setMeta(db: Db, key: string, value: string) {
  db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value')
    .run(key, value)
}

// Every write stamps its row with the next revision; phones pull rows with a revision above their cursor.
// A counter, unlike a clock, never gives two writes the same value.
export function nextRev(db: Db): number {
  const rev = currentRev(db) + 1
  setMeta(db, 'rev', String(rev))
  return rev
}

export function currentRev(db: Db): number {
  return Number(getMeta(db, 'rev') ?? 0)
}
