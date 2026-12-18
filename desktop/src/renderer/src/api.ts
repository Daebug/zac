import { useCallback, useEffect, useState } from 'react'
import type { Api, ApiMethod } from '@shared/api'

declare global {
  interface Window {
    zac: {
      call: (method: string, arg?: unknown) => Promise<unknown>
      onChanged: (callback: () => void) => () => void
    }
  }
}

type Result<K extends ApiMethod> = Awaited<ReturnType<Api[K]>>

// Calls the main process. Electron prefixes thrown errors; this strips that so messages read cleanly.
export async function call<K extends ApiMethod>(method: K, ...args: Parameters<Api[K]>): Promise<Result<K>> {
  try {
    return (await window.zac.call(method, args[0])) as Result<K>
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
  }
}

// Loads data and reloads it whenever the data changes (an edit here, or a phone syncing)
export function useApi<K extends ApiMethod>(method: K, ...args: Parameters<Api[K]>) {
  const [data, setData] = useState<Result<K> | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)
  const key = JSON.stringify(args)

  const reload = useCallback(() => {
    call(method, ...(JSON.parse(key) as Parameters<Api[K]>)).then(
      (result) => {
        setData(result)
        setError(null)
      },
      (failure: Error) => setError(failure.message),
    )
  }, [method, key])

  useEffect(() => {
    reload()
    return window.zac.onChanged(reload)
  }, [reload])

  return { data, error, reload }
}
