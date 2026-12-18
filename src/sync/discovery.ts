import * as Network from 'expo-network'

export interface FoundServer {
  name: string
  url: string
}

const PORT = 3001
const PROBE_TIMEOUT_MS = 1000
// Below OkHttp's default of 64 parallel requests, so no probe waits in its queue and times out unsent
const PARALLEL_PROBES = 48

// Resolves to the server if a ZAC Desktop answers at `url`, otherwise null
export async function probe(url: string): Promise<FoundServer | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS)
  try {
    const response = await fetch(`${url}/zac/hello`, { signal: controller.signal })
    const data = await response.json()
    return data?.app === 'zac' && typeof data.name === 'string' ? { name: data.name, url } : null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

// Asks every address on this phone's Wi-Fi for a ZAC Desktop, reporting each one to `onFound` as it answers.
// Takes up to about 6 seconds.
// shortcut: assumes a /24 network (x.y.z.1–254), which home and small-office routers use; switch to mDNS for larger networks
export async function findServers(onFound: (server: FoundServer) => void = () => {}): Promise<FoundServer[]> {
  const match = /^(\d+\.\d+\.\d+)\.\d+$/.exec(await Network.getIpAddressAsync())
  if (!match || match[0] === '0.0.0.0') return []
  const hosts = Array.from({ length: 254 }, (_, index) => `http://${match[1]}.${index + 1}:${PORT}`)
  return scanHosts(hosts, probe, onFound)
}

// Each worker takes the next host as soon as its last probe ends, so one slow address never holds up the rest
async function scanHosts(
  hosts: string[],
  check: (url: string) => Promise<FoundServer | null>,
  onFound: (server: FoundServer) => void,
): Promise<FoundServer[]> {
  const found: FoundServer[] = []
  let next = 0
  const worker = async () => {
    while (next < hosts.length) {
      const server = await check(hosts[next++])
      if (server) {
        found.push(server)
        onFound(server)
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(PARALLEL_PROBES, hosts.length) }, worker))
  return found
}

// Private LAN ranges only (10.x, 172.16–31.x, 192.168.x), so a QR can never send club data to the internet
const LAN_HOST = /^(10\.\d{1,3}|172\.(1[6-9]|2\d|3[01])|192\.168)\.\d{1,3}\.\d{1,3}:\d{1,5}$/

// Reads the QR shown by ZAC Desktop: zac://pair?host=192.168.1.5:3001&code=123456. Null for any other QR.
export function parsePairingQr(data: string): { host: string; code: string } | null {
  const match = /^zac:\/\/pair\?(.+)$/.exec(data.trim())
  if (!match) return null
  // Plain key=value pairs: the host and code never need URL escapes, and decoding could throw on bad input
  const params = new Map(match[1].split('&').map((part): [string, string] => {
    const [key, value = ''] = part.split('=')
    return [key, value]
  }))
  const host = params.get('host') ?? ''
  const code = params.get('code') ?? ''
  return LAN_HOST.test(host) && /^\d{6}$/.test(code) ? { host, code } : null
}
