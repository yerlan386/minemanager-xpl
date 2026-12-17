// Today shift, downtime list and shift reports (build guide step 4).
// Reports read the saved shift logs and volume entries: nothing is typed twice.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { format, parseISO, subDays } from 'date-fns'
import { AlertTriangle, CheckCircle2, Download, Plus } from 'lucide-react'
import { dbSelect } from '../../lib/supabase'
import { opsRpc, m3 } from '../../lib/ops'
import { useAuth } from '../../context/AuthContext'
import { can } from '../../lib/roles'
import { today, minutesBetween, friendlyError } from '../../lib/validate'
import { exportCsv } from '../../lib/exportCsv'
import { Badge } from '../../components/ui/Badge'
import { EmptyState } from '../../components/ui/EmptyState'
import { LoadingRecords, LoadError, SuccessBanner } from '../../components/ui/States'
import { logStatus } from './ProductionLog'
import { DateText } from '../../components/ui/DateText'

function useTable(table) {
  const [rows, setRows] = useState(null)
  const [err, setErr] = useState('')
  const load = useCallback(async () => {
    setErr('')
    const { data, error } = await dbSelect(table)
    if (error) { setErr(friendlyError(error)); setRows([]); return }
    setRows(data || [])
  }, [table])
  useEffect(() => { load() }, [load])
  return { rows, err, reload: load }
}

const mins = d => { const m = minutesBetween(d.start_time, d.end_time); return m && m > 0 ? m : 0 }
const sum = (arr, f) => arr.reduce((s, x) => s + Number(f(x) || 0), 0)
const statusColor = s => ({ Draft: 'gray', Submitted: 'blue', Checked: 'amber', Closed: 'green' }[s] || 'gray')
const fmtDate = d => (d ? format(parseISO(d), 'EEE d MMM') : '—')

/** Logs from before today that are not closed (amber alert next morning). */
export const unclosedLogs = (logs, day = today()) => (logs || []).filter(l => l.date < day && logStatus(l) !== 'Closed')

// ---------------------------------------------------------------------------
export function TodayShift() {
  const { user } = useAuth()
  const canWrite = can(user, 'production_write')
  const logs = useTable('production_logs')
  const wash = useTable('washing_entries')
  const strip = useTable('stripping_all')
  const actions = useTable('handover_actions')
  const settings = useTable('site_settings')
  const day = today()

  if ([logs, wash, strip, actions, settings].some(t => t.rows === null)) return <LoadingRecords />
  const err = [logs, wash, strip, actions].find(t => t.err)
  const target = settings.rows.find(s => s.key === 'daily_washing_target_m3')?.value
  const washedToday = sum(wash.rows.filter(w => w.date === day), w => w.washed_m3)
  const strippedToday = sum(strip.rows.filter(s => s.date === day), s => s.volume_m3)
  const unclosed = unclosedLogs(logs.rows, day)
  const open = actions.rows.filter(a => a.status === 'Open')

  return (
    <div className="space-y-4">
      {err && <LoadError message={err.err} onRetry={err.reload} />}
      {unclosed.length > 0 && (
        <Link to="/shift/reports#unclosed" className="flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <AlertTriangle size={16} /> {unclosed.length} shift log{unclosed.length > 1 ? 's' : ''} from before today not closed. Open the list.
        </Link>
      )}
      <div className="grid grid-cols-2 gap-3">
        {['Day', 'Night'].map(sh => {
          const l = logs.rows.find(x => x.date === day && x.shift === sh)
          return (
            <div key={sh} className="card space-y-2">
              <p className="text-xs font-bold text-gray-600 uppercase">{sh} shift · {fmtDate(day)}</p>
              {l ? <>
                <Badge color={statusColor(logStatus(l))}>{logStatus(l)}</Badge>
                <p className="text-sm">Manager: {l.manager_on_shift || '—'} · Crew {l.crew_on_site ?? '—'}</p>
                <Link to={`/shift/production/${l.id}`} className="btn-outline text-sm py-1.5">Open log</Link>
              </> : <>
                <p className="text-sm text-gray-600">Not opened yet.</p>
                {canWrite && <Link to={`/shift/production/new?shift=${sh}`} className="btn-primary text-sm py-1.5 gap-1"><Plus size={14} /> Open {sh.toLowerCase()} log</Link>}
              </>}
            </div>
          )
        })}
      </div>
      <div className="card grid grid-cols-3 gap-3 text-sm">
        <div><p className="text-gray-600">Washed today</p><p className="text-xl font-bold text-navy">{m3(washedToday)}</p>
          {target ? <p className={washedToday < target ? 'text-amber-800' : 'text-green-700'}>{Math.round((washedToday / target) * 100)}% of {m3(target)} target</p> : <p className="text-gray-600">No target set</p>}</div>
        <div><p className="text-gray-600">Stripped today</p><p className="text-xl font-bold text-navy">{m3(strippedToday)}</p></div>
        <div><p className="text-gray-600">Open handover actions</p><p className="text-xl font-bold text-navy">{open.length}</p></div>
      </div>
      <div className="flex flex-wrap gap-2">
        {canWrite && <Link to="/shift/volumes/washing" className="btn-outline text-sm">Add washing entry</Link>}
        {canWrite && <Link to="/earthmoving" className="btn-outline text-sm">Add earthmoving entry</Link>}
        {can(user, 'shift_write') && <Link to="/shift/handover/new" className="btn-outline text-sm">New handover</Link>}
      </div>
      {open.length > 0 && (
        <div className="card">
          <h3 className="font-bold text-navy mb-2">Actions carried from earlier shifts</h3>
          <ul className="text-sm space-y-1">{open.map(a => <li key={a.id} className="flex gap-2"><span className="text-amber-700">•</span><span className="flex-1">{a.action}</span>
            <Link to={`/shift/handover/${a.handover_id}`} className="text-navy underline text-xs">handover</Link></li>)}</ul>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
export function DowntimeList() {
  const logs = useTable('production_logs')
  const [from, setFrom] = useState(format(subDays(new Date(), 30), 'yyyy-MM-dd'))
  const [to, setTo] = useState(today())
  const [reason, setReason] = useState('')
  const rows = useMemo(() => (logs.rows || [])
    .filter(l => l.date >= from && l.date <= to)
    .flatMap(l => (l.downtime_entries || []).map((d, i) => ({ key: `${l.id}-${i}`, log_id: l.id, date: l.date, shift: l.shift, ...d, minutes: mins(d) })))
    .filter(d => !reason || d.reason === reason)
    .sort((a, b) => b.date.localeCompare(a.date)), [logs.rows, from, to, reason])
  const reasons = [...new Set((logs.rows || []).flatMap(l => (l.downtime_entries || []).map(d => d.reason)).filter(Boolean))].sort()

  if (logs.rows === null) return <LoadingRecords />
  return (
    <div className="space-y-4">
      {logs.err && <LoadError message={logs.err} onRetry={logs.reload} />}
      <div className="card grid grid-cols-2 sm:grid-cols-4 gap-3 items-end">
        <div><label htmlFor="d-from" className="form-label">From</label><input id="d-from" type="date" className="form-input" value={from} max={to} onChange={e => setFrom(e.target.value)} /></div>
        <div><label htmlFor="d-to" className="form-label">To</label><input id="d-to" type="date" className="form-input" value={to} min={from} onChange={e => setTo(e.target.value)} /></div>
        <div><label htmlFor="d-r" className="form-label">Reason</label><select id="d-r" className="form-select" value={reason} onChange={e => setReason(e.target.value)}>
          <option value="">All</option>{reasons.map(r => <option key={r}>{r}</option>)}</select></div>
        <button disabled={!rows.length} onClick={() => exportCsv(`downtime-${from}-to-${to}`, [
          { key: 'date', label: 'Date' }, { key: 'shift', label: 'Shift' }, { key: 'what', label: 'What stopped' }, { key: 'start_time', label: 'Start' },
          { key: 'end_time', label: 'End' }, { key: 'minutes', label: 'Minutes' }, { key: 'reason', label: 'Reason' }], rows)} className="btn-outline gap-1.5"><Download size={16} /> Export</button>
      </div>
      {rows.length === 0 ? <EmptyState title="No downtime in these dates" description="Downtime is recorded on each shift log." /> : (
        <div className="card overflow-x-auto p-0">
          <table className="w-full text-sm"><thead className="bg-slate text-left"><tr>
            <th className="p-2">Date</th><th className="p-2">Shift</th><th className="p-2">What stopped</th><th className="p-2">Time</th><th className="p-2 text-right">Minutes</th><th className="p-2">Reason</th></tr></thead>
            <tbody>{rows.map(d => <tr key={d.key} className="border-t">
              <td className="p-2"><Link to={`/shift/production/${d.log_id}`} className="text-navy underline"><DateText iso={d.date} /></Link></td><td className="p-2">{d.shift}</td>
              <td className="p-2">{d.what || '—'}</td><td className="p-2">{d.start_time}–{d.end_time}</td><td className="p-2 text-right">{d.minutes}</td>
              <td className="p-2">{d.reason || <span className="text-red-700 font-semibold">Missing</span>}</td></tr>)}</tbody>
            <tfoot><tr className="border-t font-semibold"><td className="p-2" colSpan={4}>Total</td><td className="p-2 text-right">{sum(rows, d => d.minutes)}</td><td /></tr></tfoot>
          </table>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
export function ShiftReports() {
  const { user } = useAuth()
  const canDone = ['Manager', 'Engineer', 'HSE'].includes(user?.role)
  const logs = useTable('production_logs')
  const wash = useTable('washing_entries')
  const strip = useTable('stripping_all')
  const actions = useTable('handover_actions')
  const [from, setFrom] = useState(format(subDays(new Date(), 14), 'yyyy-MM-dd'))
  const [to, setTo] = useState(today())
  const [comment, setComment] = useState({}); const [err, setErr] = useState(''); const [ok, setOk] = useState('')

  const daily = useMemo(() => {
    if ([logs, wash, strip].some(t => t.rows === null)) return []
    const days = {}
    const d = k => (days[k] ||= { date: k, stripped: 0, mined: 0, washed: 0, plant_hours: 0, downtime: 0, logs: [] })
    for (const s of strip.rows) if (s.date >= from && s.date <= to) d(s.date).stripped += Number(s.volume_m3 || 0)
    for (const w of wash.rows) if (w.date >= from && w.date <= to) { const x = d(w.date); x.mined += Number(w.mined_m3 || 0); x.washed += Number(w.washed_m3 || 0); x.plant_hours += Number(w.plant_hours || 0) }
    for (const l of logs.rows) if (l.date >= from && l.date <= to) {
      const x = d(l.date); x.downtime += sum(l.downtime_entries || [], mins); x.logs.push(`${l.shift}: ${logStatus(l)}`)
      if (!wash.rows.some(w => w.date === l.date)) x.plant_hours += Number(l.plant_runtime_hrs || 0)
    }
    return Object.values(days).sort((a, b) => b.date.localeCompare(a.date))
  }, [logs, wash, strip, from, to])

  const byReason = useMemo(() => {
    const r = {}
    for (const l of logs.rows || []) if (l.date >= from && l.date <= to)
      for (const e of l.downtime_entries || []) { const k = e.reason || 'No reason'; r[k] = r[k] || { reason: k, count: 0, minutes: 0 }; r[k].count++; r[k].minutes += mins(e) }
    return Object.values(r).sort((a, b) => b.minutes - a.minutes)
  }, [logs.rows, from, to])
  const maxMin = Math.max(1, ...byReason.map(r => r.minutes))

  async function done(a) {
    setErr(''); setOk('')
    if (!String(comment[a.id] || '').trim()) { setErr('Write how the action was done before marking it done.'); return }
    try { await opsRpc('handover_action_done', { p_id: a.id, p_comment: comment[a.id] }); setOk('Action marked done.'); actions.reload() } catch (x) { setErr(x.message) }
  }

  if ([logs, wash, strip, actions].some(t => t.rows === null)) return <LoadingRecords />
  const unclosed = unclosedLogs(logs.rows)
  const open = actions.rows.filter(a => a.status === 'Open')
  return (
    <div className="space-y-4">
      <SuccessBanner>{ok}</SuccessBanner>
      {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
      <div className="card grid grid-cols-2 gap-3">
        <div><label htmlFor="r-from" className="form-label">From</label><input id="r-from" type="date" className="form-input" value={from} max={to} onChange={e => setFrom(e.target.value)} /></div>
        <div><label htmlFor="r-to" className="form-label">To</label><input id="r-to" type="date" className="form-input" value={to} min={from} onChange={e => setTo(e.target.value)} /></div>
      </div>

      <section className="card space-y-2">
        <div className="flex items-center"><h3 className="font-bold text-navy flex-1">Daily production summary</h3>
          <button disabled={!daily.length} onClick={() => exportCsv(`daily-production-${from}-to-${to}`, [
            { key: 'date', label: 'Date' }, { key: 'stripped', label: 'Stripped m3' }, { key: 'mined', label: 'Mined m3' }, { key: 'washed', label: 'Washed m3' },
            { key: 'plant_hours', label: 'Plant hours' }, { key: 'downtime', label: 'Downtime min' }, { key: 'logs', label: 'Shift logs', value: r => r.logs.join('; ') }], daily)}
            className="btn-outline py-1 px-2 text-xs gap-1"><Download size={14} /> Export</button></div>
        {daily.length === 0 ? <p className="text-sm text-gray-600">No shift records in these dates.</p> : (
          <div className="overflow-x-auto"><table className="w-full text-sm"><thead className="text-left text-gray-600"><tr>
            <th className="py-1">Date</th><th className="text-right">Stripped</th><th className="text-right">Mined</th><th className="text-right">Washed</th><th className="text-right">Plant h</th><th className="text-right">Downtime</th><th className="pl-3">Logs</th></tr></thead>
            <tbody>{daily.map(r => <tr key={r.date} className="border-t">
              <td className="py-1">{fmtDate(r.date)}</td><td className="text-right">{m3(r.stripped)}</td><td className="text-right">{m3(r.mined)}</td><td className="text-right font-semibold">{m3(r.washed)}</td>
              <td className="text-right">{r.plant_hours.toFixed(1)}</td><td className="text-right">{(r.downtime / 60).toFixed(1)} h</td><td className="pl-3 text-xs">{r.logs.join(', ') || '—'}</td></tr>)}</tbody>
          </table></div>)}
      </section>

      <section className="card space-y-2">
        <h3 className="font-bold text-navy">Downtime by reason</h3>
        {byReason.length === 0 ? <p className="text-sm text-gray-600">No downtime in these dates.</p> :
          <ul className="space-y-1.5">{byReason.map(r => <li key={r.reason} className="text-sm">
            <div className="flex justify-between"><span>{r.reason} <span className="text-gray-600">({r.count})</span></span><strong>{(r.minutes / 60).toFixed(1)} h</strong></div>
            <div className="h-2 bg-gray-100 rounded-full"><div className="h-2 rounded-full bg-navy" style={{ width: `${(r.minutes / maxMin) * 100}%` }} /></div></li>)}</ul>}
      </section>

      <section id="unclosed" className="card space-y-2">
        <h3 className="font-bold text-navy">Unclosed shift logs</h3>
        {unclosed.length === 0 ? <p className="text-sm text-green-700 flex items-center gap-1"><CheckCircle2 size={16} /> Every log before today is closed.</p> :
          <ul className="divide-y">{unclosed.sort((a, b) => b.date.localeCompare(a.date)).map(l => <li key={l.id} className="py-1.5 flex items-center gap-2 text-sm">
            <span className="flex-1">{fmtDate(l.date)} · {l.shift}</span><Badge color={statusColor(logStatus(l))}>{logStatus(l)}</Badge>
            <Link to={`/shift/production/${l.id}`} className="text-navy underline text-xs">Open</Link></li>)}</ul>}
      </section>

      <section className="card space-y-2">
        <h3 className="font-bold text-navy">Handover actions still open</h3>
        {open.length === 0 ? <p className="text-sm text-green-700 flex items-center gap-1"><CheckCircle2 size={16} /> No open actions.</p> :
          <ul className="divide-y">{open.map(a => <li key={a.id} className="py-2 text-sm space-y-1">
            <div className="flex gap-2"><span className="flex-1">{a.action}</span><span className="text-xs text-gray-600">since {format(parseISO(a.created_at), 'd MMM')}</span>
              <Link to={`/shift/handover/${a.handover_id}`} className="text-navy underline text-xs">handover</Link></div>
            {canDone && <div className="flex gap-2"><input className="form-input flex-1 py-1.5" placeholder="How was it done?" aria-label={`How was "${a.action}" done`}
              value={comment[a.id] || ''} onChange={e => setComment(c => ({ ...c, [a.id]: e.target.value }))} />
              <button onClick={() => done(a)} className="btn-outline py-1 px-2 text-xs">Mark done</button></div>}
          </li>)}</ul>}
      </section>
    </div>
  )
}
