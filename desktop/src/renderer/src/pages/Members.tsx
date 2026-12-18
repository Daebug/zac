import { useMemo, useState } from 'react'
import type { MemberStatus, MemberWithStatus } from '@shared/types'
import { formatDate, plural } from '@shared/utils'
import { call, useApi } from '../api'
import {
  attempt, Button, CategoryBadge, EmptyState, IconButton, SearchBox, Segmented, SelectInput, StatusBadge, toast,
} from '../ui'
import { MemberDialog, RenewDialog } from './MemberDialogs'

type StatusFilter = 'all' | MemberStatus

const FILTER_LABELS: Record<StatusFilter, string> = { all: 'All', active: 'Active', expiring_soon: 'Expiring', expired: 'Expired' }
const FILTERS = Object.keys(FILTER_LABELS) as StatusFilter[]

const SORTS: Record<string, (a: MemberWithStatus, b: MemberWithStatus) => number> = {
  Name: (a, b) => a.name.localeCompare(b.name),
  'Expiry date': (a, b) => a.expiry_date.localeCompare(b.expiry_date),
  Newest: (a, b) => b.date_joined.localeCompare(a.date_joined),
}

function matchesSearch(member: MemberWithStatus, query: string) {
  return [member.name, member.contact, member.category, member.address].some(value => value?.toLowerCase().includes(query))
}

type Editing = { kind: 'add' } | { kind: 'edit' | 'renew'; member: MemberWithStatus } | null

export function MembersPage({ initialFilter }: { initialFilter?: MemberStatus }) {
  const { data: members = [] } = useApi('listMembers')
  const { data: settings } = useApi('getSettings')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<StatusFilter>(initialFilter ?? 'all')
  const [sort, setSort] = useState('Name')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [editing, setEditing] = useState<Editing>(null)

  const counts = useMemo(() => {
    const result: Record<StatusFilter, number> = { all: members.length, active: 0, expiring_soon: 0, expired: 0 }
    for (const member of members) result[member.status]++
    return result
  }, [members])

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return members
      .filter(m => filter === 'all' || m.status === filter)
      .filter(m => needle === '' || matchesSearch(m, needle))
      .sort(SORTS[sort])
  }, [members, query, filter, sort])

  // Selection only counts rows still on screen, so exports match what is visible
  const selectedVisible = visible.filter(m => selected.has(m.id))
  const allSelected = visible.length > 0 && selectedVisible.length === visible.length
  const toggle = (id: string) => setSelected((current) => {
    const next = new Set(current)
    if (!next.delete(id)) next.add(id)
    return next
  })

  const exportList = (format: 'csv' | 'pdf') => {
    const list = selectedVisible.length > 0 ? selectedVisible : visible
    void attempt(async () => {
      const saved = await call('exportMembers', { ids: list.map(m => m.id), format })
      if (saved) toast(`Saved ${plural(list.length, 'member')} as ${format.toUpperCase()}`)
    })
  }

  const importCsv = () => void attempt(async () => {
    const count = await call('importMembers')
    if (count !== null) toast(`Imported ${plural(count, 'member')}`)
  })

  const remove = (member: MemberWithStatus) => {
    if (!window.confirm(`Remove ${member.name}? Their past payments stay in Funds. Phones remove them on their next sync.`)) return
    void attempt(() => call('deleteMember', member.id), `${member.name} removed`)
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">Members</h1>
        <Button variant="ghost" onClick={() => void attempt(async () => {
          if (await call('saveImportTemplate')) toast('Import template saved')
        })}>Get import template</Button>
        <Button icon="upload" onClick={importCsv}>Import CSV</Button>
        <Button icon="download" onClick={() => exportList('csv')} disabled={visible.length === 0}>CSV</Button>
        <Button icon="download" onClick={() => exportList('pdf')} disabled={visible.length === 0}>PDF</Button>
        <Button icon="plus" variant="primary" onClick={() => setEditing({ kind: 'add' })} disabled={!settings}>Add Member</Button>
      </div>

      <div className="toolbar">
        <SearchBox value={query} onChange={setQuery} placeholder="Search members" />
        <Segmented
          label="Status"
          options={FILTERS.map(value => ({ value, label: `${FILTER_LABELS[value]} ${counts[value]}` }))}
          value={filter}
          onChange={setFilter}
        />
        <SelectInput value={sort} onChange={setSort} options={Object.keys(SORTS)} />
        <span className="muted">
          {selectedVisible.length > 0
            ? `${selectedVisible.length} selected · exports use the selection`
            : plural(visible.length, 'member')}
        </span>
      </div>

      <div className="table-card">
        {visible.length === 0 ? (
          members.length === 0
            ? <EmptyState icon="users" title="No members yet" message="Add a member, import a CSV, or pair a phone that has members." />
            : <EmptyState icon="search" title="No matches" message="No members match your search or filter." />
        ) : (
          <table>
            <thead>
              <tr>
                <th style={{ width: 1 }}>
                  <input type="checkbox" className="checkbox" aria-label="Select all shown members" checked={allSelected}
                    onChange={() => setSelected(allSelected ? new Set() : new Set(visible.map(m => m.id)))} />
                </th>
                <th style={{ minWidth: 170 }}>Name</th>
                <th>Category</th>
                <th>Status</th>
                <th>Contact</th>
                <th>Expires</th>
                <th><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {visible.map(member => (
                <tr key={member.id} className={selected.has(member.id) ? 'selected' : undefined}>
                  <td>
                    <input type="checkbox" className="checkbox" aria-label={`Select ${member.name}`}
                      checked={selected.has(member.id)} onChange={() => toggle(member.id)} />
                  </td>
                  <td>
                    <div className="cell-title">{member.name}</div>
                    {member.address ? <div className="cell-sub">{member.address}</div> : null}
                  </td>
                  <td><CategoryBadge category={member.category} /></td>
                  <td><StatusBadge status={member.status} /></td>
                  <td>{member.contact ?? <span className="muted">—</span>}</td>
                  <td className="num">{formatDate(member.expiry_date)}</td>
                  <td className="actions">
                    <IconButton icon="refresh" label={`Renew ${member.name}`} onClick={() => setEditing({ kind: 'renew', member })} />
                    <IconButton icon="edit" label={`Edit ${member.name}`} onClick={() => setEditing({ kind: 'edit', member })} />
                    <IconButton icon="trash" label={`Remove ${member.name}`} danger onClick={() => remove(member)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {settings && editing?.kind === 'add' ? <MemberDialog settings={settings} onClose={() => setEditing(null)} /> : null}
      {settings && editing?.kind === 'edit'
        ? <MemberDialog member={editing.member} settings={settings} onClose={() => setEditing(null)} />
        : null}
      {settings && editing?.kind === 'renew'
        ? <RenewDialog member={editing.member} settings={settings} onClose={() => setEditing(null)} />
        : null}
    </div>
  )
}
