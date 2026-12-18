import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { z } from 'zod'
import { checkLogin, issueToken, LoginLimiter, verifyToken, type PairingCodes } from './auth'
import { getMeta, type Db } from './db'
import { applySync, syncRequestSchema } from './sync'

// The API the phone app talks to (see zac/src/sync/). Listens on every network interface so phones on the Wi-Fi reach it.

export const PORT = 3001
const MAX_BODY_BYTES = 20 * 1024 * 1024

export interface ServerContext {
  db: () => Db
  pairing: PairingCodes
  name: () => string
  version: string
  onPhoneContact: () => void
}

class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
  }
}

const loginSchema = z.object({ email: z.string().max(320), password: z.string().max(1000) })
const pairSchema = z.object({ code: z.string().max(20), device_name: z.string().max(200).optional() })

function readJson(request: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    request.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(new HttpError(413, 'Too much data in one sync.'))
        request.destroy()
        return
      }
      chunks.push(chunk)
    })
    request.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch {
        reject(new HttpError(400, 'The request was not valid JSON.'))
      }
    })
    request.on('error', reject)
  })
}

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body)
  if (!result.success) {
    const issue = result.error.issues[0]
    throw new HttpError(400, `The phone sent data this PC cannot read (${issue.path.join('.')}: ${issue.message}).`)
  }
  return result.data
}

function send(response: ServerResponse, status: number, body: unknown) {
  response.writeHead(status, { 'Content-Type': 'application/json' })
  response.end(JSON.stringify(body))
}

export function startServer(context: ServerContext, port = PORT): Server {
  const limiter = new LoginLimiter()

  async function route(request: IncomingMessage): Promise<unknown> {
    const { method, url = '' } = request
    const path = url.split('?')[0]
    const db = context.db()

    if (method === 'GET' && path === '/zac/hello') {
      context.onPhoneContact()
      return { app: 'zac', name: context.name(), version: context.version }
    }

    if (method === 'POST' && path === '/auth/login') {
      const address = request.socket.remoteAddress ?? ''
      if (limiter.isLocked(address)) throw new HttpError(429, 'Too many wrong passwords. Try again in 5 minutes.')
      const { email, password } = parse(loginSchema, await readJson(request))
      const ok = checkLogin(db, email, password)
      limiter.record(address, ok)
      if (!ok) throw new HttpError(401, 'Wrong email or password.')
      const token = issueToken(db, `Signed in as ${email.trim()}`)
      context.onPhoneContact()
      return { token, account: email.trim() }
    }

    if (method === 'POST' && path === '/auth/pair') {
      const { code, device_name } = parse(pairSchema, await readJson(request))
      if (!context.pairing.redeem(code.trim())) {
        throw new HttpError(401, 'That code did not work. Check the code on the PC\'s Phones page, which changes every 5 minutes.')
      }
      const token = issueToken(db, device_name ?? 'Phone')
      context.onPhoneContact()
      return { token, account: context.name() }
    }

    if (method === 'POST' && path === '/zac/sync') {
      const token = /^Bearer (.+)$/.exec(request.headers.authorization ?? '')?.[1]
      if (!token || !verifyToken(db, token)) throw new HttpError(401, 'This phone is not signed in to this PC.')
      context.onPhoneContact()
      return applySync(db, parse(syncRequestSchema, await readJson(request)))
    }

    throw new HttpError(404, 'Not found')
  }

  const server = createServer((request, response) => {
    route(request).then(
      body => send(response, 200, body),
      (error: unknown) => {
        if (error instanceof HttpError) send(response, error.status, { error: error.message })
        else {
          console.error(error)
          send(response, 500, { error: 'The PC could not finish the sync. Try again.' })
        }
      },
    )
  })
  server.listen(port, '0.0.0.0')
  return server
}

export const clubName = (db: Db) => getMeta(db, 'club_name') ?? 'ZAC Desktop'
