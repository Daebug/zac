import { isValid, parseISO } from 'date-fns'
import { useMemo, useState } from 'react'
import {
  EXPENSE_CATEGORIES, INCOME_CATEGORIES, PAYMENT_MODES, type Transaction, type TransactionType,
} from '@shared/types'
import { DATE_RE, formatCurrency, formatDate, parseAmount, plural, summarize, today } from '@shared/utils'
import { call, useApi } from '../api'
import { attempt, Button, Dialog, EmptyState, Field, IconButton, SearchBox, Segmented, SelectInput, toast } from '../ui'

type TypeFilter = 'all' | TransactionType

const FILTER_OPTIONS: { value: TypeFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'income', label: 'Income' },
  { value: 'expense', label: 'Expenses' },
]

function matchesSearch(transaction: Transaction, query: string) {
  return [transaction.description, transaction.category, transaction.payment_mode, transaction.notes]
    .some(value => value?.toLowerCase().includes(query))
}

export function FundsPage() {
  const { data: transactions = [] } = useApi('listTransactions')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<TypeFilter>('all')
  // undefined = closed, null = adding
  const [editing, setEditing] = useState<Transaction | null | undefined>(undefined)

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return transactions
      .filter(t => filter === 'all' || t.type === filter)
      .filter(t => needle === '' || matchesSearch(t, needle))
  }, [transactions, query, filter])

  // Totals follow the filter and search, like the exported file
  const totals = useMemo(() => summarize(visible), [visible])

  const exportList = (format: 'csv' | 'pdf') => void attempt(async () => {
    const saved = await call('exportFunds', { ids: visible.map(t => t.id), format })
    if (saved) toast(`Saved ${plural(visible.length, 'transaction')} as ${format.toUpperCase()}`)
  })

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">Funds</h1>
        <Button icon="download" onClick={() => exportList('csv')} disabled={visible.length === 0}>CSV</Button>
        <Button icon="download" onClick={() => exportList('pdf')} disabled={visible.length === 0}>PDF</Button>
        <Button icon="plus" variant="primary" onClick={() => setEditing(null)}>Add Transaction</Button>
      </div>

      <div className="stats">
        <div className="stat">
          <span className="stat-label">Balance</span>
          <span className="stat-value num" style={totals.balance < 0 ? { color: 'var(--expense)' } : undefined}>
            {formatCurrency(totals.balance)}
          </span>
        </div>
        <div className="stat">
          <span className="stat-label">Income</span>
          <span className="stat-value num" style={{ color: 'var(--income)' }}>{formatCurrency(totals.income)}</span>
        </div>
        <div className="stat">
          <span className="stat-label">Expenses</span>
          <span className="stat-value num" style={{ color: 'var(--expense)' }}>{formatCurrency(totals.expenses)}</span>
        </div>
      </div>

      <div className="toolbar">
        <SearchBox value={query} onChange={setQuery} placeholder="Search transactions" />
        <Segmented label="Type" options={FILTER_OPTIONS} value={filter} onChange={setFilter} />
        <span className="muted">{plural(visible.length, 'transaction')}</span>
      </div>

      <div className="table-card">
        {visible.length === 0 ? (
          transactions.length === 0
            ? <EmptyState icon="wallet" title="No transactions yet" message="Add income or an expense, or pair a phone that has some." />
            : <EmptyState icon="search" title="No matches" message="No transactions match your search or filter." />
        ) : (
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Description</th>
                <th>Category</th>
                <th>Payment</th>
                <th className="right">Amount</th>
                <th><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {visible.map(transaction => (
                <tr key={transaction.id} className="clickable" onClick={() => setEditing(transaction)}>
                  <td className="num">{formatDate(transaction.date)}</td>
                  <td>
                    <div className="cell-title">{transaction.description}</div>
                    {transaction.notes ? <div className="cell-sub">{transaction.notes}</div> : null}
                  </td>
                  <td>{transaction.category}</td>
                  <td>{transaction.payment_mode ?? <span className="muted">—</span>}</td>
                  <td className="right num" style={{ color: transaction.type === 'income' ? 'var(--income)' : 'var(--expense)', fontWeight: 700 }}>
                    {transaction.type === 'income' ? '+' : '−'}{formatCurrency(transaction.amount)}
                  </td>
                  <td className="actions">
                    <IconButton icon="edit" label={`Edit ${transaction.description}`} onClick={() => setEditing(transaction)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {editing !== undefined
        ? <TransactionDialog transaction={editing ?? undefined} onClose={() => setEditing(undefined)} />
        : null}
    </div>
  )
}

const isDate = (value: string) => DATE_RE.test(value) && isValid(parseISO(value))

function TransactionDialog({ transaction, onClose }: { transaction?: Transaction; onClose: () => void }) {
  const [type, setType] = useState<TransactionType>(transaction?.type ?? 'income')
  const [category, setCategory] = useState(transaction?.category ?? '')
  const [description, setDescription] = useState(transaction?.description ?? '')
  const [amountText, setAmountText] = useState(transaction ? String(transaction.amount) : '')
  const [date, setDate] = useState(transaction?.date ?? today())
  const [paymentMode, setPaymentMode] = useState(transaction?.payment_mode ?? '')
  const [notes, setNotes] = useState(transaction?.notes ?? '')
  const [showErrors, setShowErrors] = useState(false)

  const categories: readonly string[] = type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES
  // A category from a phone that is not in today's list still shows, so editing never drops it
  const categoryOptions = category && !categories.includes(category) ? [category, ...categories] : categories
  const amount = parseAmount(amountText, 0.01)
  const errors = {
    category: category ? undefined : 'Pick a category',
    description: description.trim() ? undefined : 'Enter a description',
    amount: amount === null ? 'Enter an amount above 0' : undefined,
    date: isDate(date) ? undefined : 'Pick a date',
  }
  const shown = (key: keyof typeof errors) => (showErrors ? errors[key] : undefined)

  const save = () => {
    if (Object.values(errors).some(Boolean) || amount === null) {
      setShowErrors(true)
      return
    }
    const input = { type, category, description, amount, date, payment_mode: paymentMode, notes }
    void attempt(
      () => (transaction ? call('updateTransaction', { id: transaction.id, input }) : call('createTransaction', input)),
      transaction ? 'Transaction saved' : 'Transaction added',
    ).then(ok => ok && onClose())
  }

  const remove = () => {
    if (!transaction || !window.confirm(`Delete "${transaction.description}"? Phones remove it on their next sync.`)) return
    void attempt(() => call('deleteTransaction', transaction.id), 'Transaction deleted').then(ok => ok && onClose())
  }

  return (
    <Dialog
      title={transaction ? 'Edit Transaction' : 'Add Transaction'}
      onClose={onClose}
      onSubmit={save}
      footer={(
        <>
          {transaction ? <Button variant="danger" icon="trash" onClick={remove}>Delete</Button> : null}
          <span className="spacer" />
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary">Save</Button>
        </>
      )}
    >
      <Segmented
        label="Type"
        options={[{ value: 'income', label: 'Income' }, { value: 'expense', label: 'Expense' }] as const}
        value={type}
        onChange={(next) => {
          setType(next)
          setCategory('')
        }}
      />
      <div className="form-grid">
        <Field label="Category" required error={shown('category')}>
          <SelectInput value={category} onChange={setCategory} options={categoryOptions} placeholder="Choose…" />
        </Field>
        <Field label="Amount (₱)" required error={shown('amount')}>
          <input className="input" type="number" value={amountText} onChange={event => setAmountText(event.target.value)} />
        </Field>
        <Field label="Description" required error={shown('description')} wide>
          <input className="input" value={description} onChange={event => setDescription(event.target.value)} />
        </Field>
        <Field label="Date" required error={shown('date')}>
          <input className="input" type="date" value={date} onChange={event => setDate(event.target.value)} />
        </Field>
        <Field label="Payment mode">
          <SelectInput value={paymentMode} onChange={setPaymentMode} options={PAYMENT_MODES} placeholder="Not set" />
        </Field>
        <Field label="Notes" wide>
          <textarea className="input" value={notes} onChange={event => setNotes(event.target.value)} />
        </Field>
      </div>
    </Dialog>
  )
}
