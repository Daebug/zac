import { Ionicons } from '@expo/vector-icons'
import { CameraView } from 'expo-camera'
import * as Network from 'expo-network'
import { useEffect, useRef, useState } from 'react'
import { Alert, StyleSheet, Text } from 'react-native'
import { FormScreen, TextField } from '@/components/form'
import { Button, Card, Group, IconCircle, Row, TextButton } from '@/components/ui'
import { confirmDestructive, hapticSuccess } from '@/lib/feedback'
import { colors, font } from '@/lib/theme'
import { errorMessage, formatDateTime, plural } from '@/lib/utils'
import { findServers, parsePairingQr, type FoundServer } from '@/sync/discovery'
import { usePendingCount, useSyncState } from '@/sync/hooks'
import { connect, disconnect, isWifi, pair, type SyncOutcome } from '@/sync/sync'
import { useSync } from '@/sync/SyncContext'

type Subscription = ReturnType<typeof CameraView.onModernBarcodeScanned>

export default function SyncScreen() {
  const state = useSyncState()
  const pending = usePendingCount()
  const { syncing, lastOutcome, syncNow } = useSync()
  const network = Network.useNetworkState()
  const [serverUrl, setServerUrl] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [connecting, setConnecting] = useState(false)
  const [useEmail, setUseEmail] = useState(false)
  // null until the first search
  const [servers, setServers] = useState<FoundServer[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [target, setTarget] = useState<FoundServer | null>(null)
  const [code, setCode] = useState('')
  const scanSubscription = useRef<Subscription | null>(null)

  useEffect(() => () => scanSubscription.current?.remove(), [])

  const connected = Boolean(state?.email)
  const signedOut = lastOutcome?.ok === false && lastOutcome.reason === 'signed_out'
  // Shown for a first-time setup and again when the sign-in has expired or the PC removed this phone
  const showSignIn = !connected || signedOut
  const onWifi = isWifi(network)
  const server = serverUrl || state?.server_url || ''
  const account = email || state?.email || ''
  const problem = lastOutcome?.ok === false && lastOutcome.reason !== 'not_connected' ? lastOutcome.message : null

  // Runs a connect or pair, then the first sync
  const connectWith = async (action: () => Promise<SyncOutcome>) => {
    setConnecting(true)
    const outcome = await action()
    setConnecting(false)
    if (!outcome.ok) {
      Alert.alert('Could not connect', outcome.message)
      return
    }
    setPassword('')
    setCode('')
    setTarget(null)
    setServers(null)
    const result = await syncNow()
    if (result.ok) hapticSuccess()
    else Alert.alert('Connected, but the first sync failed', result.message)
  }

  const search = async () => {
    setSearching(true)
    setTarget(null)
    try {
      const found = await findServers()
      setServers(found)
      if (found.length === 1) setTarget(found[0])
    } catch {
      setServers([])
    } finally {
      setSearching(false)
    }
  }

  const scanQr = async () => {
    scanSubscription.current?.remove()
    scanSubscription.current = CameraView.onModernBarcodeScanned(({ data }) => {
      scanSubscription.current?.remove()
      scanSubscription.current = null
      const pairing = parsePairingQr(data)
      if (!pairing) {
        Alert.alert('Not a ZAC code', 'Scan the QR code on the Phones page of ZAC Desktop.')
        return
      }
      // Pairing sends all club data to this address, so the user checks it first
      Alert.alert('Pair with this PC?', `${pairing.host}\n\nThis phone's members and funds will sync with it.`, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Pair', onPress: () => void connectWith(() => pair(pairing.host, pairing.code)) },
      ])
    })
    try {
      await CameraView.launchScanner({ barcodeTypes: ['qr'] })
    } catch (error) {
      scanSubscription.current?.remove()
      scanSubscription.current = null
      Alert.alert('Could not open the scanner', errorMessage(error))
    }
  }

  const runSync = async () => {
    const outcome = await syncNow()
    if (outcome.ok) hapticSuccess()
    else Alert.alert('Sync did not finish', outcome.message)
  }

  const confirmDisconnect = () => confirmDestructive(
    'Disconnect sync?',
    'Your data stays on this phone, but changes will no longer sync with ZAC Desktop until you connect again.',
    'Disconnect',
    () => void disconnect(),
  )

  const emailForm = (
    <>
      <TextField
        label="Server address"
        value={server}
        onChangeText={setServerUrl}
        placeholder="192.168.1.5:3001"
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        hint="Your PC's address on your Wi-Fi, followed by :3001"
      />
      <TextField
        label="Email"
        value={account}
        onChangeText={setEmail}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="email-address"
        hint="The admin email and password set in ZAC Desktop."
      />
      <TextField label="Password" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" />
      <Button
        title={connected ? 'Sign In Again' : 'Connect'}
        icon="link"
        onPress={() => void connectWith(() => connect(server, account, password))}
        loading={connecting}
        disabled={!server.trim() || !account.trim() || !password}
      />
      <TextButton label="Pair with a code instead" icon="keypad-outline" onPress={() => setUseEmail(false)} />
    </>
  )

  const pairing = (
    <>
      <Button title="Find my PC" icon="search" onPress={search} loading={searching} disabled={!onWifi || connecting} />
      <Button
        title="Scan QR Code"
        icon="qr-code-outline"
        variant="secondary"
        onPress={scanQr}
        loading={connecting && !target}
        disabled={!onWifi || searching}
      />
      {servers?.length === 0 ? (
        <Text style={styles.info}>
          No PC found. Check that ZAC Desktop is open on a PC on this Wi-Fi, then search again.
        </Text>
      ) : null}
      {servers && servers.length > 0 ? (
        <Group>
          {servers.map(found => (
            <Row
              key={found.url}
              left={<IconCircle icon="desktop" tone="blue" />}
              title={found.name}
              subtitle={found.url.replace(/^https?:\/\//, '')}
              right={target?.url === found.url
                ? <Ionicons name="checkmark-circle" size={22} color={colors.accentText} />
                : undefined}
              onPress={() => setTarget(found)}
            />
          ))}
        </Group>
      ) : null}
      {target ? (
        <>
          <TextField
            label="Pairing code"
            value={code}
            onChangeText={text => setCode(text.replace(/\D/g, '').slice(0, 6))}
            placeholder="123456"
            keyboardType="number-pad"
            maxLength={6}
            hint={`The 6-digit code on the Phones page of ZAC Desktop on ${target.name}`}
          />
          <Button
            title="Pair"
            icon="link"
            onPress={() => void connectWith(() => pair(target.url, code))}
            loading={connecting}
            disabled={code.length !== 6}
          />
        </>
      ) : null}
      <TextButton label="Use email and password instead" icon="mail-outline" onPress={() => setUseEmail(true)} />
    </>
  )

  return (
    <FormScreen>
      {connected ? (
        <Group>
          <Row left={<IconCircle icon="person" tone="gold" />} title={state?.email ?? ''} subtitle={state?.server_url ?? ''} />
          <Row
            left={<IconCircle icon="time" tone="blue" />}
            title="Last synced"
            subtitle={state?.last_synced_at ? formatDateTime(state.last_synced_at) : 'Never'}
          />
          <Row
            left={<IconCircle icon={pending > 0 ? 'cloud-upload' : 'checkmark-circle'} tone={pending > 0 ? 'warning' : 'success'} />}
            title={pending > 0 ? `${plural(pending, 'change')} waiting to sync` : 'Everything is synced'}
          />
        </Group>
      ) : (
        <Card>
          <Text style={styles.info}>
            The app works fully offline. Pair it with ZAC Desktop to keep both in step whenever this phone is on the
            same Wi-Fi as your PC.
          </Text>
        </Card>
      )}

      {problem ? <Text style={styles.problem}>{problem}</Text> : null}
      {showSignIn && !onWifi ? <Text style={styles.problem}>Connect this phone to the same Wi-Fi as the PC.</Text> : null}

      {showSignIn
        ? (useEmail ? emailForm : pairing)
        : <Button title="Sync Now" icon="sync" onPress={runSync} loading={syncing} />}
      {connected ? <Button title="Disconnect" variant="secondary" onPress={confirmDisconnect} /> : null}
    </FormScreen>
  )
}

const styles = StyleSheet.create({
  info: { fontFamily: font.regular, fontSize: 15, lineHeight: 22, color: colors.muted },
  problem: { fontFamily: font.medium, fontSize: 14, lineHeight: 20, color: colors.expense },
})
