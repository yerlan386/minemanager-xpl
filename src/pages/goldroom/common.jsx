import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { format, subDays } from 'date-fns'
import { goldSelect } from '../../lib/gold'
import { today } from '../../lib/validate'
import { useAuth } from '../../context/AuthContext'
import { can } from '../../lib/roles'

export function useGoldWriter() {
  const { user } = useAuth()
  return { user, canWrite: can(user, 'goldroom_write'), isManager: user?.role === 'Manager', isFinance: user?.role === 'Finance' }
}

/** Loads a gold table; rows is null while loading. */
export function useGoldRows(table, opts) {
  const [rows, setRows] = useState(null)
  const [err, setErr] = useState('')
  const key = JSON.stringify(opts || {})
  const load = useCallback(async () => {
    setErr('')
    try { setRows(await goldSelect(table, opts)) } catch (e) { setErr(e.message); setRows([]) }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [table, key])
  useEffect(() => { load() }, [load])
  return { rows, err, reload: load }
}

export function useGoldRow(table, id) {
  const [row, setRow] = useState(undefined) // undefined = loading, null = not found
  const [err, setErr] = useState('')
  const load = useCallback(async () => {
    if (!id) { setRow(null); return }
    try { const r = await goldSelect(table, { match: { id } }); setRow(r[0] || null) } catch (e) { setErr(e.message); setRow(null) }
  }, [table, id])
  useEffect(() => { load() }, [load])
  return { row, err, reload: load }
}

export function useDateFilter(days = 90) {
  const [from, setFrom] = useState(format(subDays(new Date(), days), 'yyyy-MM-dd'))
  const [to, setTo] = useState(today())
  return { from, to, setFrom, setTo }
}

export function Filters({ df, status, setStatus, statuses, owner, setOwner, owners, q, setQ, placeholder }) {
  return (
    <div className="card grid grid-cols-2 sm:grid-cols-5 gap-3">
      <div><label htmlFor="g-from" className="form-label">From</label>
        <input id="g-from" type="date" className="form-input" value={df.from} max={df.to} onChange={e => df.setFrom(e.target.value)} /></div>
      <div><label htmlFor="g-to" className="form-label">To</label>
        <input id="g-to" type="date" className="form-input" value={df.to} min={df.from} onChange={e => df.setTo(e.target.value)} /></div>
      <div><label htmlFor="g-st" className="form-label">Status</label>
        <select id="g-st" className="form-select" value={status} onChange={e => setStatus(e.target.value)}>
          <option value="">All</option>{statuses.map(s => <option key={s}>{s}</option>)}</select></div>
      <div><label htmlFor="g-ow" className="form-label">Entered by</label>
        <select id="g-ow" className="form-select" value={owner} onChange={e => setOwner(e.target.value)}>
          <option value="">Anyone</option>{owners.map(o => <option key={o}>{o}</option>)}</select></div>
      <div className="col-span-2 sm:col-span-1"><label htmlFor="g-q" className="form-label">Search</label>
        <input id="g-q" className="form-input" placeholder={placeholder} value={q} onChange={e => setQ(e.target.value)} /></div>
    </div>
  )
}

export function BackHeader({ to, title, children }) {
  const nav = useNavigate()
  return (
    <div className="flex items-center gap-2">
      {to ? <Link to={to} className="p-2 hover:bg-gray-100 rounded-xl" aria-label="Back"><ArrowLeft size={20} className="text-navy" /></Link>
          : <button onClick={() => nav(-1)} className="p-2 hover:bg-gray-100 rounded-xl" aria-label="Back"><ArrowLeft size={20} className="text-navy" /></button>}
      <h2 className="text-lg font-bold text-navy flex-1">{title}</h2>
      {children}
    </div>
  )
}

export function Row({ label, children, strong }) {
  return (
    <div className="flex justify-between gap-4 py-1.5 border-b border-gray-100 last:border-0 text-sm">
      <span className="text-gray-600">{label}</span>
      <span className={`text-right ${strong ? 'font-bold text-navy' : 'text-gray-900'}`}>{children ?? '—'}</span>
    </div>
  )
}

export function StatusPill({ status }) {
  const c = {
    Draft: 'bg-gray-100 text-gray-700', Closed: 'bg-green-100 text-green-800', Open: 'bg-amber-100 text-amber-800',
    'In safe': 'bg-green-100 text-green-800', 'In transit': 'bg-amber-100 text-amber-800', 'With buyer': 'bg-blue-100 text-blue-800',
    Sold: 'bg-gray-200 text-gray-700', Poured: 'bg-gray-200 text-gray-700', Pending: 'bg-amber-100 text-amber-800',
    Approved: 'bg-green-100 text-green-800', Rejected: 'bg-red-100 text-red-800',
  }[status] || 'bg-gray-100 text-gray-700'
  return <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${c}`}>{status}</span>
}

export function ErrorBox({ children }) {
  if (!children) return null
  return <p role="alert" className="text-sm font-medium text-red-800 bg-red-50 border border-red-200 rounded-xl px-3 py-2">{children}</p>
}

export function PersonSelect({ label, value, onChange, staff, error, disabled, required = true, exclude }) {
  return (
    <div className="space-y-1">
      <label className="block text-sm font-semibold text-gray-800">{label}{required && <span className="text-red-600 ml-1" aria-hidden="true">*</span>}</label>
      <select className={`form-select${error ? ' border-red-500' : ''}`} value={value || ''} disabled={disabled} aria-invalid={!!error}
        onChange={e => onChange(e.target.value)} aria-label={label}>
        <option value="">Pick a person…</option>
        {staff.filter(s => s.name !== exclude).map(s => <option key={s.id} value={s.name}>{s.name}</option>)}
      </select>
      {error && <p role="alert" className="text-sm font-medium text-red-700">{error}</p>}
    </div>
  )
}
