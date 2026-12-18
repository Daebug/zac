import { useMemo } from 'react'
import { daysUntil, formatCurrency, formatDate, plural, summarize } from '@shared/utils'
import type { Navigate } from '../App'
import { useApi } from '../api'
import { Button, EmptyState, StatusBadge } from '../ui'

const RECENT_COUNT = 6

export function DashboardPage({ navigate }: { navigate: Navigate }) {
  const { data: members = [] } = useApi('listMembers')
  const { data: transactions = [] } = useApi('listTransactions')
  const totals = useMemo(() => summarize(transactions), [transactions])

  const count = (status: 'active' | 'expiring_soon' | 'expired') => members.filter(m => m.status === status).length
  // Who to chase for renewal: expiring soon first, soonest first
  const dueSoon = useMemo(
    () => members.filter(m => m.status === 'expiring_soon').sort((a, b) => a.expiry_date.localeCompare(b.expiry_date)),
    [members],
  )

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">Overview</h1>
      </div>

      <div className="stats">
        <button type="button" className="stat" onClick={() => navigate('members', 'active')}>
          <span className="stat-label">Active members</span>
          <span className="stat-value num">{count('active')}</span>
        </button>
        <button type="button" className="stat" onClick={() => navigate('members', 'expiring_soon')}>
          <span className="stat-label">Expiring soon</span>
          <span className="stat-value num" style={{ color: 'var(--warning-fg)' }}>{count('expiring_soon')}</span>
        </button>
        <button type="button" className="stat" onClick={() => navigate('members', 'expired')}>
          <span className="stat-label">Expired</span>
          <span className="stat-value num" style={{ color: 'var(--danger-fg)' }}>{count('expired')}</span>
        </button>
        <button type="button" className="stat" onClick={() => navigate('funds')}>
          <span className="stat-label">Club balance</span>
          <span className="stat-value num" style={totals.balance < 0 ? { color: 'var(--expense)' } : undefined}>
            {formatCurrency(totals.balance)}
          </span>
        </button>
      </div>

      <section className="section">
        <div className="section-head">
          <h2 className="section-title">Renewals due</h2>
          {dueSoon.length > 0 ? <Button variant="ghost" onClick={() => navigate('members', 'expiring_soon')}>See all</Button> : null}
        </div>
        <div className="table-card">
          {dueSoon.length === 0 ? (
            <EmptyState icon="check" title="No renewals due" message="No membership expires within the warning period." />
          ) : (
            <table>
              <thead><tr><th>Name</th><th>Status</th><th>Contact</th><th>Expires</th></tr></thead>
              <tbody>
                {dueSoon.slice(0, RECENT_COUNT).map(member => (
                  <tr key={member.id}>
                    <td className="cell-title">{member.name}</td>
                    <td><StatusBadge status={member.status} /></td>
                    <td>{member.contact ?? <span className="muted">—</span>}</td>
                    <td className="num">
                      {formatDate(member.expiry_date)}
                      <span className="cell-sub"> · in {plural(Math.max(0, daysUntil(member.expiry_date)), 'day')}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <h2 className="section-title">Recent transactions</h2>
          {transactions.length > 0 ? <Button variant="ghost" onClick={() => navigate('funds')}>See all</Button> : null}
        </div>
        <div className="table-card">
          {transactions.length === 0 ? (
            <EmptyState icon="receipt" title="No transactions yet" message="Income and expenses from this PC and paired phones show here." />
          ) : (
            <table>
              <thead><tr><th>Date</th><th>Description</th><th>Category</th><th className="right">Amount</th></tr></thead>
              <tbody>
                {transactions.slice(0, RECENT_COUNT).map(transaction => (
                  <tr key={transaction.id}>
                    <td className="num">{formatDate(transaction.date)}</td>
                    <td className="cell-title">{transaction.description}</td>
                    <td>{transaction.category}</td>
                    <td className="right num" style={{ color: transaction.type === 'income' ? 'var(--income)' : 'var(--expense)', fontWeight: 700 }}>
                      {transaction.type === 'income' ? '+' : '−'}{formatCurrency(transaction.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  )
}
