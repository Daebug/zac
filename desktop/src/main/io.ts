import { isValid, parseISO } from 'date-fns'
import { STATUS_LABEL, type MemberInput, type MemberWithStatus, type Transaction } from '@shared/types'
import { calcAge, DATE_RE, formatCurrency, formatDate, MAX_AMOUNT, plural, summarize } from '@shared/utils'

// CSV and PDF formats match the phone app (zac/src/lib/io.ts), so files move freely between the two

type Cell = string | number | null

export const MEMBER_CSV_COLUMNS = [
  'name', 'gender', 'birth_date', 'category', 'contact', 'address', 'date_joined', 'fee', 'expiry_date', 'notes',
] as const
const FUNDS_CSV_COLUMNS = ['date', 'type', 'category', 'description', 'amount', 'payment_mode', 'notes'] as const
const CLUB_NAME = 'Zamboanga Archery Club'

// ── CSV ─────────────────────────────────────────────────────────────────────

function csvCell(value: Cell): string {
  const text = value === null ? '' : String(value)
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

function toCsv(rows: Cell[][]): string {
  return rows.map(row => row.map(csvCell).join(',')).join('\r\n')
}

export const membersCsv = (members: MemberWithStatus[]) =>
  toCsv([[...MEMBER_CSV_COLUMNS], ...members.map(member => MEMBER_CSV_COLUMNS.map(column => member[column]))])

export const fundsCsv = (transactions: Transaction[]) =>
  toCsv([[...FUNDS_CSV_COLUMNS], ...transactions.map(t => FUNDS_CSV_COLUMNS.map(column => t[column]))])

export const importTemplateCsv = () => toCsv([[...MEMBER_CSV_COLUMNS]])

// Splits CSV text into rows of cells, honouring quoted cells that contain commas, quotes or line breaks
function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  const source = text.replace(/^\uFEFF/, '')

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

// ── PDF ─────────────────────────────────────────────────────────────────────

const HTML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }

const escapeHtml = (value: Cell) =>
  value === null ? '' : String(value).replace(/[&<>"']/g, char => HTML_ESCAPES[char])

function printedOn(count: string): string {
  const date = new Date().toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric' })
  return `Printed ${date} · ${count}`
}

function htmlDocument(title: string, subtitle: string, headers: string[], rows: Cell[][], totals: [string, string][] = []) {
  const cells = (tag: string, values: Cell[]) =>
    `<tr>${values.map(value => `<${tag}>${escapeHtml(value)}</${tag}>`).join('')}</tr>`
  const footer = totals.length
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

export function membersHtml(members: MemberWithStatus[]): string {
  return htmlDocument(
    `${CLUB_NAME} — Members`,
    printedOn(plural(members.length, 'member')),
    ['Name', 'Category', 'Age', 'Contact', 'Address', 'Date Joined', 'Expiry Date', 'Status'],
    members.map(member => [
      member.name,
      member.category,
      calcAge(member.birth_date),
      member.contact,
      member.address,
      formatDate(member.date_joined),
      formatDate(member.expiry_date),
      STATUS_LABEL[member.status],
    ]),
  )
}

export function fundsHtml(transactions: Transaction[]): string {
  const totals = summarize(transactions)
  return htmlDocument(
    `${CLUB_NAME} — Funds`,
    printedOn(plural(transactions.length, 'transaction')),
    ['Date', 'Type', 'Category', 'Description', 'Amount', 'Payment', 'Notes'],
    transactions.map(t => [
      formatDate(t.date),
      t.type === 'income' ? 'Income' : 'Expense',
      t.category,
      t.description,
      `${t.type === 'income' ? '+' : '−'}${formatCurrency(t.amount)}`,
      t.payment_mode,
      t.notes,
    ]),
    [
      ['Total Income', formatCurrency(totals.income)],
      ['Total Expenses', formatCurrency(totals.expenses)],
      ['Balance', formatCurrency(totals.balance)],
    ],
  )
}
