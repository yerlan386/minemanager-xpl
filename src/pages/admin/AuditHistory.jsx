import { useEffect, useState, useCallback } from 'react'
import { format, parseISO, subDays } from 'date-fns'
import { useSearchParams } from 'react-router-dom'
import { Download, History } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { exportCsv } from '../../lib/exportCsv'
import { friendlyError } from '../../lib/validate'
import { LoadingRecords, LoadError } from '../../components/ui/States'
import { EmptyState } from '../../components/ui/EmptyState'

const ACTIONS = ['insert', 'update', 'delete', 'sign_in', 'sign_out', 'sign_in_failed', 'account_locked',
  'export', 'reset_link_sent', 'password_set_by_manager', 'screen_locked', 'screen_unlocked']
const ACTION_LABEL = {
  insert: 'Created', update: 'Changed', delete: 'Deleted', sign_in: 'Signed in', sign_out: 'Signed out',
  sign_in_failed: 'Failed sign-in', account_locked: 'Account locked', export: 'Exported',
  reset_link_sent: 'Reset link sent', password_set_by_manager: 'Password set by Manager',
  screen_locked: 'Screen locked (idle)', screen_unlocked: 'Screen unlocked',
}
const LIMIT = 300

// Manager only. Read-only: the database refuses any change or delete of audit rows.
export default function AuditHistory() {
  const [rows, setRows] = useState(null)
  const [err, setErr] = useState('')
  const [params] = useSearchParams()
  const [from, setFrom] = useState(format(subDays(new Date(), params.get('q') ? 365 : 7), 'yyyy-MM-dd'))
  const [to, setTo] = useState(format(new Date(), 'yyyy-MM-dd'))
  const [action, setAction] = useState('')
  const [q, setQ] = useState(params.get('q') || '')
  const [open, setOpen] = useState(null)

  const load = useCallback(async () => {
    setRows(null); setErr('')
    let query = supabase.from('audit_log').select('*')
      .gte('at', `${from}T00:00:00`).lte('at', `${to}T23:59:59.999`)
      .order('at', { ascending: false }).limit(LIMIT)
    if (action) query = query.eq('action', action)
    const { data, error } = await query
    if (error) { setErr(friendlyError(error)); setRows([]); return }
    setRows(data || [])
  }, [from, to, action])
  useEffect(() => { load() }, [load])

  const needle = q.trim().toLowerCase()
  const shown = (rows || []).filter(r => !needle ||
    [r.actor_name, r.actor_role, r.table_name, r.record_id, r.device, JSON.stringify(r.new_data || {})]
      .some(v => String(v || '').toLowerCase().includes(needle)))

  function doExport() {
    exportCsv(`audit-history-${from}-to-${to}`, [
      { key: 'at', label: 'When', value: r => format(parseISO(r.at), 'yyyy-MM-dd HH:mm:ss') },
      { key: 'actor_name', label: 'Who' }, { key: 'actor_role', label: 'Role' },
      { key: 'action', label: 'What', value: r => ACTION_LABEL[r.action] || r.action },
      { key: 'table_name', label: 'Record type' }, { key: 'record_id', label: 'Record' },
      { key: 'device', label: 'Device' }, { key: 'place', label: 'Place' },
    ], shown)
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-navy">Audit history</h1>
          <p className="text-xs text-gray-600">Who created, changed, deleted, exported and signed in. Nobody can edit it.</p>
        </div>
        <button onClick={doExport} disabled={!shown.length} className="btn-outline text-sm py-2 gap-1.5 shrink-0">
          <Download size={16} /> Export
        </button>
      </div>

      <div className="card grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div><label htmlFor="a-from" className="form-label">From</label>
          <input id="a-from" type="date" className="form-input" value={from} max={to} onChange={e => setFrom(e.target.value)} /></div>
        <div><label htmlFor="a-to" className="form-label">To</label>
          <input id="a-to" type="date" className="form-input" value={to} min={from} onChange={e => setTo(e.target.value)} /></div>
        <div><label htmlFor="a-act" className="form-label">Action</label>
          <select id="a-act" className="form-select" value={action} onChange={e => setAction(e.target.value)}>
            <option value="">All actions</option>
            {ACTIONS.map(a => <option key={a} value={a}>{ACTION_LABEL[a]}</option>)}
          </select></div>
        <div><label htmlFor="a-q" className="form-label">Search</label>
          <input id="a-q" className="form-input" placeholder="Name, record…" value={q} onChange={e => setQ(e.target.value)} /></div>
      </div>

      {err && <LoadError message={err} onRetry={load} />}
      {rows === null ? <LoadingRecords /> : shown.length === 0 ? (
        <EmptyState icon={History} title="No audit entries" description="Nothing was recorded for these dates and filters." />
      ) : (
        <div className="card p-0 divide-y divide-gray-100">
          {shown.map(r => (
            <button key={r.id} onClick={() => setOpen(open === r.id ? null : r.id)} className="w-full text-left px-4 py-3 hover:bg-gray-50">
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm text-gray-900">
                  <strong className="text-navy">{r.actor_name || (r.new_data?.email ?? 'Unknown')}</strong>
                  {r.actor_role && <span className="text-gray-600"> · {r.actor_role}</span>}
                  {' '}<span className={r.action === 'sign_in_failed' || r.action === 'account_locked' || r.action === 'delete' ? 'text-red-700 font-semibold' : ''}>
                    {ACTION_LABEL[r.action] || r.action}</span>
                  {r.table_name && <span className="text-gray-700"> {r.table_name.replace(/_/g, ' ')}</span>}
                </p>
                <span className="text-xs text-gray-600 shrink-0">{format(parseISO(r.at), 'd MMM HH:mm')}</span>
              </div>
              {r.device && <p className="text-[11px] text-gray-500">{r.device}</p>}
              {open === r.id && (r.old_data || r.new_data) && (
                <pre className="mt-2 text-[11px] bg-gray-50 rounded-lg p-2 overflow-x-auto whitespace-pre-wrap">
{r.old_data && 'Before: ' + JSON.stringify(r.old_data, null, 1) + '\n'}{r.new_data && 'After: ' + JSON.stringify(r.new_data, null, 1)}
                </pre>
              )}
            </button>
          ))}
          {rows.length === LIMIT && <p className="px-4 py-3 text-xs text-gray-600">Showing the newest {LIMIT}. Narrow the dates to see older entries.</p>}
        </div>
      )}
    </div>
  )
}
