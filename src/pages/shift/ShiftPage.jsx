import { useState, useEffect, useCallback } from 'react'
import { Link, NavLink, Routes, Route } from 'react-router-dom'
import { format, parseISO, subDays } from 'date-fns'
import { Plus, ChevronRight, Pickaxe, Download } from 'lucide-react'
import { dbSelect } from '../../lib/supabase'
import { StatusBadge, Badge } from '../../components/ui/Badge'
import { EmptyState } from '../../components/ui/EmptyState'
import { LoadingRecords, LoadError } from '../../components/ui/States'
import ShiftHandover from './ShiftHandover'
import ProductionLog from './ProductionLog'
import { useStaff } from '../../hooks/useStaff'
import { useAuth } from '../../context/AuthContext'
import { can } from '../../lib/roles'
import { today, friendlyError } from '../../lib/validate'
import { exportCsv } from '../../lib/exportCsv'
import { NotFound } from '../system/SystemPages'
import Volumes from './Volumes'
import { TodayShift, DowntimeList, ShiftReports } from './ShiftReports'

function Tabs() {
  const cls = ({ isActive }) => `flex-1 min-w-[5.5rem] py-2.5 text-sm font-semibold rounded-xl text-center transition-colors ${
    isActive ? 'bg-white text-navy shadow-sm' : 'text-gray-600'}`
  return (
    <div className="flex flex-wrap gap-1 bg-gray-100 rounded-xl p-1">
      <NavLink to="/shift" end className={cls}>Today</NavLink>
      <NavLink to="/shift/production" className={cls}>Shift logs</NavLink>
      <NavLink to="/shift/handovers" className={cls}>Handovers</NavLink>
      <NavLink to="/shift/volumes" className={cls}>Volumes</NavLink>
      <NavLink to="/shift/downtime" className={cls}>Downtime</NavLink>
      <NavLink to="/shift/reports" className={cls}>Reports</NavLink>
    </div>
  )
}

function HandoverList() {
  const { user } = useAuth()
  const canWrite = can(user, 'shift_write')
  const staff = useStaff({ activeOnly: false })
  const [rows, setRows] = useState(null)
  const [err, setErr] = useState('')
  const [from, setFrom] = useState(format(subDays(new Date(), 30), 'yyyy-MM-dd'))
  const [to, setTo] = useState(today())
  const [status, setStatus] = useState('')
  const [person, setPerson] = useState('')
  const [q, setQ] = useState('')

  const load = useCallback(async () => {
    setErr('')
    const { data, error } = await dbSelect('shift_handovers')
    if (error) { setErr(friendlyError(error)); setRows([]); return }
    setRows(data || [])
  }, [])
  useEffect(() => { load() }, [load])

  const name = id => staff.find(e => e.id === id)?.name || '—'
  const needle = q.trim().toLowerCase()
  const shown = (rows || [])
    .filter(h => (!from || h.date >= from) && (!to || h.date <= to))
    .filter(h => !status || (status === 'Submitted' ? h.submitted : !h.submitted))
    .filter(h => !person || h.outgoing_supervisor_id === person || h.incoming_supervisor_id === person)
    .filter(h => !needle || [h.incidents_summary, h.equipment_status, h.outstanding_tasks, h.safety_notes, name(h.outgoing_supervisor_id), name(h.incoming_supervisor_id)]
      .some(v => String(v || '').toLowerCase().includes(needle)))
    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.created_at || '').localeCompare(a.created_at || ''))

  function doExport() {
    exportCsv(`handovers-${from}-to-${to}`, [
      { key: 'date', label: 'Date' }, { key: 'shift', label: 'Shift' },
      { key: 'out', label: 'Outgoing', value: h => name(h.outgoing_supervisor_id) },
      { key: 'in', label: 'Incoming', value: h => name(h.incoming_supervisor_id) },
      { key: 'plant_status', label: 'Plant status', value: h => h.plant_status || h.overall_status },
      { key: 'machines_down', label: 'Machines down', value: h => h.machines_down || h.equipment_status },
      { key: 'cleanup_due', label: 'Clean-up due', value: h => h.cleanup_due ? 'Yes' : '' },
      { key: 'outstanding_tasks', label: 'Actions for next shift' }, { key: 'safety_notes', label: 'Safety issues' },
      { key: 'submitted', label: 'Status', value: h => h.locked ? 'Signed and locked' : h.submitted ? 'Submitted' : 'Draft' },
    ], shown)
  }

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        {canWrite && <Link to="/shift/handover/new" className="btn-primary flex-1 gap-1.5"><Plus size={16} /> New handover</Link>}
        <button onClick={doExport} disabled={!shown.length} className="btn-outline gap-1.5 px-3"><Download size={16} /> Export</button>
      </div>
      <div className="card grid grid-cols-2 sm:grid-cols-5 gap-3">
        <div><label htmlFor="h-from" className="form-label">From</label>
          <input id="h-from" type="date" className="form-input" value={from} max={to} onChange={e => setFrom(e.target.value)} /></div>
        <div><label htmlFor="h-to" className="form-label">To</label>
          <input id="h-to" type="date" className="form-input" value={to} min={from} onChange={e => setTo(e.target.value)} /></div>
        <div><label htmlFor="h-st" className="form-label">Status</label>
          <select id="h-st" className="form-select" value={status} onChange={e => setStatus(e.target.value)}>
            <option value="">All</option><option>Draft</option><option>Submitted</option></select></div>
        <div><label htmlFor="h-p" className="form-label">Person</label>
          <select id="h-p" className="form-select" value={person} onChange={e => setPerson(e.target.value)}>
            <option value="">Anyone</option>{staff.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
        <div className="col-span-2 sm:col-span-1"><label htmlFor="h-q" className="form-label">Search</label>
          <input id="h-q" className="form-input" placeholder="Notes, names…" value={q} onChange={e => setQ(e.target.value)} /></div>
      </div>
      {err && <LoadError message={err} onRetry={load} />}
      {rows === null ? <LoadingRecords /> : shown.length === 0 ? (
        <EmptyState icon={Pickaxe} title={rows.length === 0 ? 'No handovers yet' : 'No handovers match these filters'}
          description={rows.length === 0 ? 'Submit the first shift handover to start the record.' : 'Change the dates or clear the filters.'}
          action={canWrite && rows.length === 0 && <Link to="/shift/handover/new" className="btn-primary">New handover</Link>} />
      ) : (
        <div className="space-y-2">
          {shown.map(h => (
            <Link key={h.id} to={`/shift/handover/${h.id}`}
              className="card flex items-center justify-between gap-4 hover:shadow-md transition-shadow">
              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2 mb-1">
                  <span className="text-xs font-bold text-white bg-navy px-2 py-0.5 rounded-full">{h.shift}</span>
                  <span className="text-sm font-semibold text-navy">{h.date ? format(parseISO(h.date), 'EEE d MMM yyyy') : '—'}</span>
                  <StatusBadge status={h.overall_status || 'Normal'} />
                  <Badge color={h.submitted ? 'green' : 'amber'}>{h.locked ? 'Signed and locked' : h.submitted ? 'Submitted' : 'Draft'}</Badge>
                  {h.cleanup_due && <Badge color="blue">Clean-up due</Badge>}
                </div>
                <p className="text-xs text-gray-700 truncate">{name(h.outgoing_supervisor_id)} → {name(h.incoming_supervisor_id)}</p>
                {(h.plant_status || h.machines_down) && <p className="text-xs text-gray-600 mt-1 truncate">{h.plant_status}{h.machines_down ? ` · Down: ${h.machines_down}` : ''}</p>}
              </div>
              <ChevronRight size={18} className="text-gray-500 shrink-0" />
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}

function WithTabs({ children }) {
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold text-navy">Shift</h1>
      <Tabs />
      {children}
    </div>
  )
}

export default function ShiftPage() {
  return (
    <Routes>
      <Route index element={<WithTabs><TodayShift /></WithTabs>} />
      <Route path="handovers" element={<WithTabs><HandoverList /></WithTabs>} />
      <Route path="volumes/*" element={<WithTabs><Volumes /></WithTabs>} />
      <Route path="downtime" element={<WithTabs><DowntimeList /></WithTabs>} />
      <Route path="reports" element={<WithTabs><ShiftReports /></WithTabs>} />
      <Route path="production/*" element={<WithTabs><ProductionLog /></WithTabs>} />
      <Route path="handover/:id" element={<ShiftHandover />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  )
}
