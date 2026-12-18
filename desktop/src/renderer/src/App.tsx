import { useState } from 'react'
import type { MemberStatus } from '@shared/types'
import { formatDateTime } from '@shared/utils'
import { useApi } from './api'
import { DashboardPage } from './pages/Dashboard'
import { FundsPage } from './pages/Funds'
import { MembersPage } from './pages/Members'
import { PhonesPage } from './pages/Phones'
import { SettingsPage } from './pages/Settings'
import { SetupPage } from './pages/Setup'
import { Icon, ToastHost, type IconName } from './ui'

export type Page = 'dashboard' | 'members' | 'funds' | 'phones' | 'settings'

// Opens a page; Members can open with a status filter already chosen
export type Navigate = (page: Page, filter?: MemberStatus) => void

const NAV: { page: Page; label: string; icon: IconName }[] = [
  { page: 'dashboard', label: 'Overview', icon: 'home' },
  { page: 'members', label: 'Members', icon: 'users' },
  { page: 'funds', label: 'Funds', icon: 'wallet' },
  { page: 'phones', label: 'Phones', icon: 'phone' },
  { page: 'settings', label: 'Settings', icon: 'settings' },
]

export function App() {
  const { data: status } = useApi('status')
  const [page, setPage] = useState<Page>('dashboard')
  const [memberFilter, setMemberFilter] = useState<MemberStatus | undefined>()

  if (!status) return null
  if (!status.setupDone) return <><SetupPage /><ToastHost /></>

  const navigate: Navigate = (next, filter) => {
    setMemberFilter(filter)
    setPage(next)
  }

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">ZAC</div>
          <div>
            <div className="brand-name">{status.clubName}</div>
            <div className="brand-sub">Club manager</div>
          </div>
        </div>
        <nav className="nav" aria-label="Pages">
          {NAV.map(item => (
            <button key={item.page} type="button" className="nav-item" aria-current={page === item.page ? 'page' : undefined}
              onClick={() => navigate(item.page)}>
              <Icon name={item.icon} />
              {item.label}
            </button>
          ))}
        </nav>
        <div className="sidebar-foot">
          {status.serverError
            ? <span className="problem">Phones cannot connect</span>
            : status.lastPhoneContact
              ? <>Last phone contact<br /><strong>{formatDateTime(status.lastPhoneContact)}</strong></>
              : 'No phone has connected yet'}
        </div>
      </aside>
      <main className="main">
        {page === 'dashboard' ? <DashboardPage navigate={navigate} /> : null}
        {page === 'members' ? <MembersPage key={memberFilter ?? 'all'} initialFilter={memberFilter} /> : null}
        {page === 'funds' ? <FundsPage /> : null}
        {page === 'phones' ? <PhonesPage status={status} /> : null}
        {page === 'settings' ? <SettingsPage status={status} /> : null}
      </main>
      <ToastHost />
    </div>
  )
}
