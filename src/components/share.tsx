import * as Sharing from 'expo-sharing'
import { useRef, useState, type ComponentRef, type Ref } from 'react'
import { ActivityIndicator, Alert, Modal, Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { captureRef } from 'react-native-view-shot'
import { shareReportPdf, shareReportText, type Cell, type Report } from '@/lib/io'
import { colors, font, radius, space, type Tone } from '@/lib/theme'
import { errorMessage } from '@/lib/utils'
import { Group, IconCircle, Row, type IconName } from './ui'

type Format = 'csv' | 'pdf' | 'png' | 'jpg' | 'text'
type ImageFormat = 'png' | 'jpg'

export interface ShareRequest {
  report: Report
  // What is being shared, e.g. "12 members"
  label: string
  // Lists also offer the same rows as a CSV file
  csv?: () => Promise<void>
}

// shortcut: the image is one bitmap drawn at screen density, so long lists could run the phone out of memory;
// split it into several images if the club needs bigger ones
const IMAGE_ROW_LIMIT = 40

const OPTIONS: { format: Format; title: string; subtitle: string; icon: IconName; tone: Tone }[] = [
  { format: 'csv', title: 'Spreadsheet (CSV)', subtitle: 'Opens in Excel or Google Sheets', icon: 'grid', tone: 'success' },
  { format: 'pdf', title: 'PDF', subtitle: 'A printable document', icon: 'document', tone: 'danger' },
  { format: 'png', title: 'Image (PNG)', subtitle: 'A sharp picture for chats', icon: 'image', tone: 'blue' },
  { format: 'jpg', title: 'Image (JPG)', subtitle: 'A smaller picture file', icon: 'images', tone: 'purple' },
  { format: 'text', title: 'Text', subtitle: 'Paste into any message', icon: 'chatbubble-ellipses', tone: 'gold' },
]

const isImage = (format: Format | null): format is ImageFormat => format === 'png' || format === 'jpg'

// Bottom sheet that shares one report in the format the user picks
export function ShareSheet({ request, onClose }: { request: ShareRequest | null; onClose: () => void }) {
  const insets = useSafeAreaInsets()
  const [busy, setBusy] = useState<Format | null>(null)
  const tableRef = useRef<ComponentRef<typeof View>>(null)
  // onLayout can fire more than once; only the first one captures
  const captureStarted = useRef(false)

  const finish = (error?: unknown) => {
    setBusy(null)
    if (error) Alert.alert('Could not share', errorMessage(error))
    else onClose()
  }

  const choose = async (format: Format) => {
    if (!request || busy) return
    if (isImage(format) && request.report.rows.length > IMAGE_ROW_LIMIT) {
      Alert.alert(
        'Too many rows for an image',
        `An image fits up to ${IMAGE_ROW_LIMIT} rows. Share as PDF, or search, filter or select fewer.`,
      )
      return
    }
    setBusy(format)
    // Images are captured once the off-screen table has been laid out
    if (isImage(format)) {
      captureStarted.current = false
      return
    }
    try {
      if (format === 'csv') await request.csv?.()
      else if (format === 'pdf') await shareReportPdf(request.report)
      else await shareReportText(request.report)
      finish()
    } catch (error) {
      finish(error)
    }
  }

  const capture = async () => {
    if (!request || !isImage(busy) || captureStarted.current) return
    captureStarted.current = true
    try {
      const uri = await captureRef(tableRef, { format: busy, quality: 0.92, result: 'tmpfile', fileName: request.report.name })
      await Sharing.shareAsync(uri, {
        mimeType: busy === 'png' ? 'image/png' : 'image/jpeg',
        dialogTitle: request.report.title,
      })
      finish()
    } catch (error) {
      finish(error)
    }
  }

  return (
    <Modal
      visible={request !== null}
      transparent
      animationType="slide"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={busy ? () => {} : onClose}
    >
      <Pressable style={styles.backdrop} onPress={busy ? undefined : onClose} accessibilityLabel="Close" />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + space.lg }]}>
        <View style={styles.handle} />
        <View>
          <Text style={styles.title}>Share</Text>
          <Text style={styles.subtitle} numberOfLines={1}>{request?.label}</Text>
        </View>
        <Group>
          {OPTIONS.filter(option => option.format !== 'csv' || request?.csv).map(option => (
            <Row
              key={option.format}
              left={<IconCircle icon={option.icon} tone={option.tone} />}
              title={option.title}
              subtitle={option.subtitle}
              right={busy === option.format ? <ActivityIndicator color={colors.accentText} /> : undefined}
              chevron={busy !== option.format}
              onPress={() => void choose(option.format)}
            />
          ))}
        </Group>
      </View>

      {request && isImage(busy) ? (
        <View style={styles.offscreen} pointerEvents="none">
          <ReportTable ref={tableRef} report={request.report} onLayout={() => requestAnimationFrame(() => void capture())} />
        </View>
      ) : null}
    </Modal>
  )
}

// Wider columns for the columns with longer text
function columnWeights(report: Report): number[] {
  const length = (cell: Cell) => (cell === null ? 0 : String(cell).length)
  return report.headers.map((header, column) => {
    const longest = Math.max(header.length, ...report.rows.map(row => length(row[column])))
    return Math.min(3, Math.max(1, longest / 10))
  })
}

// The report drawn as a picture: white card, gold header row, totals at the bottom
function ReportTable({ report, ref, onLayout }: { report: Report; ref: Ref<ComponentRef<typeof View>>; onLayout: () => void }) {
  const weights = columnWeights(report)
  const cells = (values: Cell[], style: object) => values.map((value, column) => (
    <Text key={column} style={[style, { flex: weights[column] }]} numberOfLines={2}>{value ?? ''}</Text>
  ))
  return (
    <View
      ref={ref}
      collapsable={false}
      onLayout={onLayout}
      style={[styles.report, { width: report.headers.length > 3 ? 720 : 480 }]}
    >
      <View style={styles.reportHeading}>
        <Text style={styles.reportTitle}>{report.title}</Text>
        <Text style={styles.reportSubtitle}>{report.subtitle}</Text>
      </View>
      <View style={[styles.reportRow, styles.reportHeaderRow]}>{cells(report.headers, styles.reportHeaderCell)}</View>
      {report.rows.map((row, index) => (
        <View key={index} style={[styles.reportRow, index > 0 && styles.reportDivider]}>{cells(row, styles.reportCell)}</View>
      ))}
      {report.totals ? (
        <View style={styles.reportTotals}>
          {report.totals.map(([label, value]) => (
            <Text key={label} style={styles.reportTotal}>{label}: {value}</Text>
          ))}
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(28, 25, 23, 0.4)' },
  sheet: {
    backgroundColor: colors.background,
    borderTopLeftRadius: radius.lg + 8,
    borderTopRightRadius: radius.lg + 8,
    paddingHorizontal: space.lg,
    paddingTop: space.sm,
    gap: space.lg,
  },
  handle: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: colors.divider },
  title: { fontFamily: font.bold, fontSize: 22, color: colors.text },
  subtitle: { fontFamily: font.regular, fontSize: 15, color: colors.muted, marginTop: 2 },
  offscreen: { position: 'absolute', top: 0, left: -10_000 },
  report: { backgroundColor: colors.card, padding: space.xl, gap: 0 },
  reportHeading: { gap: space.xs, marginBottom: space.lg },
  reportTitle: { fontFamily: font.bold, fontSize: 22, color: colors.text },
  reportSubtitle: { fontFamily: font.regular, fontSize: 13, color: colors.muted },
  reportRow: { flexDirection: 'row', gap: space.md, paddingHorizontal: space.md, paddingVertical: space.sm + 2 },
  reportHeaderRow: { backgroundColor: colors.tones.gold.bg, borderRadius: radius.sm },
  reportDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider },
  reportHeaderCell: { fontFamily: font.semibold, fontSize: 12, color: colors.accentText },
  reportCell: { fontFamily: font.regular, fontSize: 13, lineHeight: 18, color: colors.text },
  reportTotals: { alignItems: 'flex-end', gap: space.xs, marginTop: space.lg },
  reportTotal: { fontFamily: font.bold, fontSize: 14, color: colors.text },
})
