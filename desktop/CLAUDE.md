# CLAUDE.md

## What this is

ZAC Desktop is the PC side of the ZAC archery club app. It is a full club manager (members, funds, club defaults) and the sync server that ZAC phones (the Expo app in the repo root, `..`) pair with over Wi-Fi. Electron 45 + electron-vite, React renderer, Node's built-in `node:sqlite` (no native modules), npm.

## Commands

```bash
npm run dev        # electron-vite dev (hot reload)
npm run build      # build to out/
npm run typecheck  # tsc --noEmit
npm test           # vitest: sync merge, auth/pairing, HTTP API
npm run dist       # Windows NSIS installer in dist/
```

Data lives in `%APPDATA%\ZAC Desktop\zac.db`; backups in `%APPDATA%\ZAC Desktop\backups`.

## Layout

- `src/shared/` — types and date/money helpers used by both processes; they mirror the phone's `src/types.ts` and `src/lib/utils.ts` and must stay in step with them.
- `src/main/` — Electron main process. `db.ts` (append-only SQL migrations via `PRAGMA user_version`, revision counter), `store.ts` (domain writes), `sync.ts` (merge), `auth.ts` (admin password, phone tokens, pairing codes), `server.ts` (HTTP API for phones), `api.ts` (IPC handlers for the window), `backup.ts`, `io.ts` (CSV/PDF, same formats as the phone).
- `src/preload/` — exposes `window.zac.call(method, arg)` and `onChanged`. The window never uses the network server; everything goes through the one IPC channel typed by `src/shared/api.ts`.
- `src/renderer/` — React UI. Tokens in `styles.css` are copied from the phone's `src/lib/theme.ts`.

## Phone API (port 3001, all interfaces)

- `GET /zac/hello` → `{ app: 'zac', name, version }`; no auth, used by the phone's Wi-Fi scan.
- `POST /auth/pair { code, device_name }` and `POST /auth/login { email, password }` → `{ token, account }`.
- `POST /zac/sync` (Bearer) → `{ server_time, members, transactions, settings }`; the contract is the phone's `src/sync/sync.ts`.
- Errors are `{ error }` with a status; 401 makes the phone ask to pair again.

## Invariants

- Every write to members/transactions/settings goes through `store.ts`, which stamps `rev = nextRev()`. Phones pull rows with `rev > last_pulled_at`; `server_time` is the current rev as text.
- Deletes are soft (`deleted_at`) and tombstones are never purged, so every phone learns about them. Every read for the UI filters `deleted_at IS NULL`.
- Merge is last-write-wins on `updated_at`. A pushed row that loses is returned in the same response so the phone takes the newer copy. A fresh PC's settings row has the epoch `updated_at`, so the first phone keeps its settings.
- Phone tokens are stored as SHA-256 hashes and expire after 30 days without a sync. Pairing codes exist only while the Phones page is open, last 5 minutes, work once, and are replaced after 5 wrong tries.
- Restoring a backup bumps every row's rev above anything phones have seen, so phones re-pull the restored data.
- Adding a synced column means a new migration here, the zod schema in `sync.ts`, the phone's schema and its `applyResponse` field lists.
