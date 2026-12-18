import * as Network from 'expo-network'
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { AppState } from 'react-native'
import { isOnWifi, isWifi, sync, type SyncOutcome } from './sync'

interface SyncContextValue {
  syncing: boolean
  // Result of the most recent attempt; null before the first one
  lastOutcome: SyncOutcome | null
  syncNow: () => Promise<SyncOutcome>
}

const SyncContext = createContext<SyncContextValue | null>(null)

export function SyncProvider({ children }: { children: ReactNode }) {
  const [syncing, setSyncing] = useState(false)
  const [lastOutcome, setLastOutcome] = useState<SyncOutcome | null>(null)

  const syncNow = useCallback(async () => {
    setSyncing(true)
    const outcome = await sync()
    setLastOutcome(outcome)
    setSyncing(false)
    return outcome
  }, [])

  // Sync when the app opens, each time it returns to the foreground, and when the phone joins Wi-Fi
  useEffect(() => {
    void syncNow()
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') void syncNow()
    })
    // The listener reports changes only, so start from the current state
    let wasOnWifi = false
    void isOnWifi().then((onWifi) => { wasOnWifi = onWifi })
    const network = Network.addNetworkStateListener((state) => {
      const onWifi = isWifi(state)
      if (onWifi && !wasOnWifi) void syncNow()
      wasOnWifi = onWifi
    })
    return () => {
      appState.remove()
      network.remove()
    }
  }, [syncNow])

  const value = useMemo(() => ({ syncing, lastOutcome, syncNow }), [syncing, lastOutcome, syncNow])
  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>
}

export function useSync(): SyncContextValue {
  const context = useContext(SyncContext)
  if (!context) throw new Error('useSync must be used inside SyncProvider')
  return context
}
