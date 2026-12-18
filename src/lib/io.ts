import { isValid, parseISO } from 'date-fns'
import * as DocumentPicker from 'expo-document-picker'
import { File, Paths } from 'expo-file-system'
import * as Print from 'expo-print'
import * as Sharing from 'expo-sharing'
import { Share } from 'react-native'
import {
  STATUS_LABEL, type Member, type MemberInput, type MemberStatus, type MemberWithStatus, type Transaction,
} from '@/types'
import { calcAge, formatCurrency, formatDate, MAX_AMOUNT, plural } from './utils'

const CSV_COLUMNS = [
  'name', 'gender', 'birth_date', 'category', 'contact', 'address', 'date_joined', 'fee', 'expiry_date', 'notes',
] as const
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
// US Letter landscape, in points
const PDF_PAGE = { width: 792, height: 612 }

// ── CSV ─────────────────────────────────────────────────────────────────────

function csvCell(value: string | number | null): string {
  const text = value === null ? '' : String(value)
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

function toCsv(rows: (string | number | null)[][]): string {
  return rows.map(row => row.map(csvCell).join(',')).join('\r\n')
}

// Splits CSV text into rows of cells, honouring quoted cells that contain commas, quotes or line breaks
function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  const source = text.replace(/^﻿/, '')

  for (let i = 0; i < source.length; i++) {
    const char = source[i]
    if (quoted) {
      if (char === '"' && source[i + 1] === '"') {
        cell += '"'
        i++
      } else if (char === '"') {
        quoted = false
      } else {
        cell += char
      }
    } else if (char === '"') {
      quoted = true
    } else if (char === ',') {
      row.push(cell)
      cell = ''
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[i + 1] === '\n') i++
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else {
      cell += char
    }
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell)
    rows.push(row)
  }
  return rows.filter(cells => cells.some(value => value.trim() !== ''))
}

const isDate = (value: string) => DATE_RE.test(value) && isValid(parseISO(value))

// Turns CSV text into members. Throws with the row number of the first problem, so nothing is imported half-way.
export function parseMembersCsv(text: string): MemberInput[] {
  const [header, ...lines] = parseCsv(text)
  if (!header || lines.length === 0) throw new Error('The file has no member rows.')

  const columns = header.map(name => name.trim().toLowerCase())
  if (!columns.includes('name')) throw new Error('The file needs a "name" column. Use the template to get the right columns.')

  return lines.map((cells, index) => {
    const value = (column: string) => (cells[columns.indexOf(column)] ?? '').trim()
    const fail = (problem: string): never => {
      // +2: one for the header row, one because rows are counted from 1
      throw new Error(`Row ${index + 2}: ${problem}`)
    }
    const fee = Number(value('fee'))

    if (!value('name')) fail('name is required')
    if (!isDate(value('date_joined'))) fail('date_joined must be a date like 2025-01-31')
    if (!isDate(value('expiry_date'))) fail('expiry_date must be a date like 2025-01-31')
    if (value('birth_date') && !isDate(value('birth_date'))) fail('birth_date must be a date like 2000-01-31')
    if (value('fee') === '' || !Number.isFinite(fee) || fee < 0 || fee > MAX_AMOUNT) fail('fee must be a number of 0 or more')

    return {
      name: value('name'),
      gender: value('gender'),
      birth_date: value('birth_date'),
      category: value('category'),
      contact: value('contact'),
      address: value('address'),
      date_joined: value('date_joined'),
      fee: Math.round(fee * 100) / 100,
      expiry_date: value('expiry_date'),
      notes: value('notes'),
    }
  })
}

// Lets the user pick a CSV file. Resolves to null if they cancel.
export async function pickMembersCsv(): Promise<MemberInput[] | null> {
  const result = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true })
  if (result.canceled) return null
  return parseMembersCsv(await new File(result.assets[0].uri).text())
}

// ── Sharing ─────────────────────────────────────────────────────────────────

function cacheFile(name: string): File {
  const file = new File(Paths.cache, name)
  if (file.exists) file.delete()
  return file
}

async function shareText(name: string, text: string, mimeType: string) {
  const file = cacheFile(name)
  file.create()
  await file.write(text)
  await Sharing.shareAsync(file.uri, { mimeType, dialogTitle: name })
}

async function sharePdf(name: string, html: string) {
  const { uri } = await Print.printToFileAsync({ html, ...PDF_PAGE })
  const file = cacheFile(name)
  await new File(uri).move(file)
  await Sharing.shareAsync(file.uri, { mimeType: 'application/pdf', dialogTitle: name })
}

export function exportMembersCsv(members: MemberWithStatus[]) {
  const rows = members.map(member => CSV_COLUMNS.map(column => member[column]))
  return shareText('zac-members.csv', toCsv([[...CSV_COLUMNS], ...rows]), 'text/csv')
}

const FUNDS_CSV_COLUMNS = ['date', 'type', 'category', 'description', 'amount', 'payment_mode', 'notes'] as const

export function exportFundsCsv(transactions: Transaction[]) {
  const rows = transactions.map(transaction => FUNDS_CSV_COLUMNS.map(column => transaction[column]))
  return shareText('zac-funds.csv', toCsv([[...FUNDS_CSV_COLUMNS], ...rows]), 'text/csv')
}

export function shareImportTemplate() {
  return shareText('zac-import-template.csv', toCsv([[...CSV_COLUMNS]]), 'text/csv')
}

// ── Reports (PDF, image and text share one shape) ──────────────────────────

export type Cell = string | number | null

export interface Report {
  // File name without extension
  name: string
  title: string
  subtitle: string
  headers: string[]
  rows: Cell[][]
  totals?: [label: string, value: string][]
}

const CLUB_NAME = 'Zamboanga Archery Club'

function printedOn(count: string): string {
  const date = new Date().toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric' })
  return `Printed ${date} · ${count}`
}

const signedAmount = (transaction: Transaction) =>
  `${transaction.type === 'income' ? '+' : '−'}${formatCurrency(transaction.amount)}`

export function membersReport(members: MemberWithStatus[]): Report {
  return {
    name: 'zac-members',
    title: `${CLUB_NAME} — Members`,
    subtitle: printedOn(plural(members.length, 'member')),
    headers: ['Name', 'Category', 'Age', 'Contact', 'Address', 'Date Joined', 'Expiry Date', 'Status'],
    rows: members.map(member => [
      member.name,
      member.category,
      calcAge(member.birth_date),
      member.contact,
      member.address,
      formatDate(member.date_joined),
      formatDate(member.expiry_date),
      STATUS_LABEL[member.status],
    ]),
  }
}

export function fundsReport(transactions: Transaction[], totals: { income: number; expenses: number; balance: number }): Report {
  return {
    name: 'zac-funds',
    title: `${CLUB_NAME} — Funds`,
    subtitle: printedOn(plural(transactions.length, 'transaction')),
    headers: ['Date', 'Type', 'Category', 'Description', 'Amount', 'Payment', 'Notes'],
    rows: transactions.map(transaction => [
      formatDate(transaction.date),
      transaction.type === 'income' ? 'Income' : 'Expense',
      transaction.category,
      transaction.description,
      signedAmount(transaction),
      transaction.payment_mode,
      transaction.notes,
    ]),
    totals: [
      ['Total Income', formatCurrency(totals.income)],
      ['Total Expenses', formatCurrency(totals.expenses)],
      ['Balance', formatCurrency(totals.balance)],
    ],
  }
}

// One member's details followed by their payments, as label/value rows
export function memberReport(member: Member, status: MemberStatus, payments: Transaction[]): Report {
  const age = calcAge(member.birth_date)
  const details: [string, Cell][] = [
    ['Status', STATUS_LABEL[status]],
    ['Category', member.category],
    ['Gender', member.gender],
    ['Age', age],
    ['Date of birth', member.birth_date && formatDate(member.birth_date)],
    ['Phone / email', member.contact],
    ['Address', member.address],
    ['Date joined', formatDate(member.date_joined)],
    ['Expiry date', formatDate(member.expiry_date)],
    ['Fee', formatCurrency(member.fee)],
    ['Notes', member.notes],
  ]
  return {
    name: `zac-${member.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    title: member.name,
    subtitle: `${CLUB_NAME} · ${printedOn(plural(payments.length, 'payment'))}`,
    headers: ['Detail', 'Value'],
    rows: [
      ...details.filter(([, value]) => value !== null && value !== ''),
      ...payments.map(payment => [
        `Paid ${formatDate(payment.date)}`,
        [formatCurrency(payment.amount), payment.payment_mode].filter(Boolean).join(' · '),
      ]),
    ],
  }
}

// Plain text for chat apps: one line per row, empty cells skipped
export function reportText(report: Report): string {
  const lines = report.rows.map(row => row.filter(cell => cell !== null && cell !== '').join(' · '))
  const totals = report.totals?.map(([label, value]) => `${label}: ${value}`) ?? []
  return [report.title, report.subtitle, '', ...lines, ...(totals.length ? ['', ...totals] : [])].join('\n')
}

// ── PDF ─────────────────────────────────────────────────────────────────────

const HTML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }

function escapeHtml(value: Cell): string {
  return value === null ? '' : String(value).replace(/[&<>"']/g, char => HTML_ESCAPES[char])
}

function htmlDocument({ title, subtitle, headers, rows, totals }: Report): string {
  const cells = (tag: string, values: Cell[]) =>
    `<tr>${values.map(value => `<${tag}>${escapeHtml(value)}</${tag}>`).join('')}</tr>`
  const footer = totals
    ? `<tfoot>${totals.map(([label, value]) =>
      `<tr><td colspan="${headers.length}">${escapeHtml(label)}: ${escapeHtml(value)}</td></tr>`).join('')}</tfoot>`
    : ''
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>
  body { font-family: Helvetica, Arial, sans-serif; color: #0f172a; margin: 24px; }
  h1 { font-size: 18px; margin: 0 0 4px; }
  p { font-size: 11px; color: #64748b; margin: 0 0 14px; }
  table { width: 100%; border-collapse: collapse; font-size: 10px; }
  th { background: #1e2a5e; color: #fff; text-align: left; padding: 6px; }
  td { padding: 6px; border-bottom: 1px solid #e2e8f0; vertical-align: top; }
  tfoot td { font-weight: bold; border-bottom: none; text-align: right; }
</style>
</head>
<body>
<h1>${escapeHtml(title)}</h1>
<p>${escapeHtml(subtitle)}</p>
<table>
<thead>${cells('th', headers)}</thead>
<tbody>${rows.map(row => cells('td', row)).join('')}</tbody>
${footer}
</table>
</body>
</html>`
}

export function shareReportPdf(report: Report) {
  return sharePdf(`${report.name}.pdf`, htmlDocument(report))
}

export function shareReportText(report: Report) {
  return Share.share({ title: report.title, message: reportText(report) })
}

export function exportMembersPdf(members: MemberWithStatus[]) {
  return shareReportPdf(membersReport(members))
}

export function exportFundsPdf(transactions: Transaction[], totals: { income: number; expenses: number; balance: number }) {
  return shareReportPdf(fundsReport(transactions, totals))
}
