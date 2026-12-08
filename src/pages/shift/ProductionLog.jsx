import { useState, useEffect, useCallback, useMemo } from 'react'
import { Link, useNavigate, useParams, useLocation, Routes, Route } from 'react-router-dom'
import { format, parseISO, subDays } from 'date-fns'
import { Plus, Trash2, Download, ChevronRight, ArrowLeft, Factory } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { dbUpsert, dbSelect, supabase } from '../../lib/supabase'
import { can } from '../../lib/roles'
import { Input, Select, NumberInput, VoiceTextarea } from '../../components/ui/FormField'
import { EmptyState } from '../../components/ui/EmptyState'
import { Badge } from '../../components/ui/Badge'
import { LoadingRecords, LoadError, SuccessBanner } from '../../components/ui/States'
import { SHIFT_TYPES, DOWNTIME_REASONS, WEATHER_OPTIONS, PROBLEM_CATEGORIES, LOG_STATUSES } from '../../data/constants'
import { useStaff } from '../../hooks/useStaff'
import { PhotoField } from '../../components/ui/PhotoField'
import { rules, check, minutesBetween, today, friendlyError } from '../../lib/validate'
import { exportCsv } from '../../lib/exportCsv'

// Production Log: plant tonnes, run time and downtime per shift. No gold here:
// gold is recorded only in the Gold Room.
export const SHIFT_HOURS = 12

const blank = () => ({
  id: crypto.randomUUID(),
  date: today(),
  shift: 'Day',
  manager_on_shift: '',
  weather: '',
  weather_comment: '',
  work_area_block_ids: [],
  crew_on_site: '',
  crew_correction_reason: '',
  activities: '',
  problems: [],
  photos: [],
  ore_processed: '',
  plant_runtime_hrs: '',
  downtime_entries: [],
  status: 'Draft',
  submitted: false,
})

const downtimeMinutes = entries => (entries || []).reduce((s, d) => {
  const m = minutesBetween(d.start_time, d.end_time)
  return s + (m && m > 0 ? m : 0)
}, 0)
const hrs = m => (m / 60).toFixed(1)
export const logStatus = l => l.status || (l.submitted ? 'Submitted' : 'Draft')

export function validateProductionLog(rec, { submit, existing = [] }) {
  const errors = check(rec, {
    date: [rules.required('Date'), rules.notFuture('Date')],
    shift: [rules.required('Shift')],
    ore_processed: [rules.nonNegative('Ore processed')],
    crew_on_site: [rules.nonNegative('Crew on site'), rules.wholeNumber('Crew on site')],
    plant_runtime_hrs: [rules.nonNegative('Plant run time'), rules.maxValue('Plant run time', SHIFT_HOURS, ' hours in one shift')],
  })
  if (submit && (rec.plant_runtime_hrs === '' || rec.plant_runtime_hrs == null)) errors.plant_runtime_hrs = 'Plant run time is required to submit.'
  if (submit && !rec.manager_on_shift) errors.manager_on_shift = 'Pick the Manager on shift.'
  if (rec.crew_on_site !== '' && rec.crew_on_site != null && rec.crew_calculated != null && Number(rec.crew_on_site) !== rec.crew_calculated
      && !String(rec.crew_correction_reason || '').trim()) errors.crew_correction_reason = `Attendance shows ${rec.crew_calculated}. Say why the number is different.`
  const pe = {}
  ;(rec.problems || []).forEach((pr, i) => {
    const e = {}
    if (!pr.category) e.category = 'Pick a category.'
    if (!String(pr.text || '').trim()) e.text = 'Describe the problem.'
    if (Object.keys(e).length) pe[i] = e
  })
  if (Object.keys(pe).length) errors.problems = pe
  if (submit && (rec.problems || []).some(pr => pr.category === 'safety' || (pr.category === 'breakdown' && pr.major)) && !(rec.photos || []).length)
    errors.photos = 'A photo is required when a safety problem or major breakdown is reported.'
  const dt = {}
  ;(rec.downtime_entries || []).forEach((d, i) => {
    const e = {}
    if (!d.start_time) e.start_time = 'Start time is required.'
    if (!d.end_time) e.end_time = 'End time is required.'
    const m = minutesBetween(d.start_time, d.end_time)
    if (m !== null && m <= 0) e.end_time = 'End time must be after start time.'
    if (!d.reason) e.reason = 'Pick a reason.'
    if (Object.keys(e).length) dt[i] = e
  })
  if (Object.keys(dt).length) errors.downtime = dt
  const down = downtimeMinutes(rec.downtime_entries)
  if (!errors.plant_runtime_hrs && Number(rec.plant_runtime_hrs || 0) * 60 + down > SHIFT_HOURS * 60) {
    errors.plant_runtime_hrs = `Plant run time plus downtime (${hrs(down)} h) cannot be more than the ${SHIFT_HOURS}-hour shift.`
  }
  const dup = existing.find(l => l.id !== rec.id && l.date === rec.date && l.shift === rec.shift)
  if (dup) errors.duplicate = dup
  return errors
}

// ─── List ────────────────────────────────────────────────────────────────────
function ProductionList() {
  const { user } = useAuth()
  const canWrite = can(user, 'production_write')
  const [logs, setLogs] = useState(null)
  const [err, setErr] = useState('')
  const [from, setFrom] = useState(format(subDays(new Date(), 30), 'yyyy-MM-dd'))
  const [to, setTo] = useState(today())
  const [status, setStatus] = useState('')
  const [owner, setOwner] = useState('')
  const [q, setQ] = useState('')

  const load = useCallback(async () => {
    setErr('')
    const { data, error } = await dbSelect('production_logs')
    if (error) { setErr(friendlyError(error)); setLogs([]); return }
    setLogs(data || [])
  }, [])
  useEffect(() => { load() }, [load])

  const owners = useMemo(() => [...new Set((logs || []).map(l => l.created_by).filter(Boolean))].sort(), [logs])
  const needle = q.trim().toLowerCase()
  const shown = (logs || [])
    .filter(l => (!from || l.date >= from) && (!to || l.date <= to))
    .filter(l => !status || logStatus(l) === status || (status === 'Not closed' && logStatus(l) !== 'Closed'))
    .filter(l => !owner || l.created_by === owner)
    .filter(l => !needle || [l.shift, l.created_by, ...(l.downtime_entries || []).map(d => d.reason)]
      .some(v => String(v || '').toLowerCase().includes(needle)))
    .sort((a, b) => (b.date + (b.shift === 'Night' ? 1 : 0)).localeCompare(a.date + (a.shift === 'Night' ? 1 : 0)))

  const totals = shown.reduce((t, l) => ({ ore: t.ore + (Number(l.ore_processed) || 0), run: t.run + (Number(l.plant_runtime_hrs) || 0),
    down: t.down + downtimeMinutes(l.downtime_entries) }), { ore: 0, run: 0, down: 0 })

  function doExport() {
    exportCsv(`production-log-${from}-to-${to}`, [
      { key: 'date', label: 'Date' }, { key: 'shift', label: 'Shift' },
      { key: 'ore_processed', label: 'Ore processed (t)' }, { key: 'plant_runtime_hrs', label: 'Plant run time (h)' },
      { key: 'downtime', label: 'Downtime (h)', value: l => hrs(downtimeMinutes(l.downtime_entries)) },
      { key: 'reasons', label: 'Downtime reasons', value: l => (l.downtime_entries || []).map(d => d.reason).join('; ') },
      { key: 'status', label: 'Status', value: logStatus }, { key: 'manager_on_shift', label: 'Manager on shift' }, { key: 'crew_on_site', label: 'Crew' },
      { key: 'created_by', label: 'Entered by' },
    ], shown)
  }

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        {canWrite && <Link to="/shift/production/new" className="btn-primary flex-1 gap-2"><Plus size={18} /> Log production</Link>}
        <button onClick={doExport} disabled={!shown.length} className="btn-outline gap-1.5 px-3"><Download size={16} /> Export</button>
      </div>

      <div className="card grid grid-cols-2 sm:grid-cols-5 gap-3">
        <div><label htmlFor="p-from" className="form-label">From</label>
          <input id="p-from" type="date" className="form-input" value={from} max={to} onChange={e => setFrom(e.target.value)} /></div>
        <div><label htmlFor="p-to" className="form-label">To</label>
          <input id="p-to" type="date" className="form-input" value={to} min={from} onChange={e => setTo(e.target.value)} /></div>
        <div><label htmlFor="p-st" className="form-label">Status</label>
          <select id="p-st" className="form-select" value={status} onChange={e => setStatus(e.target.value)}>
            <option value="">All</option>{LOG_STATUSES.map(x => <option key={x}>{x}</option>)}<option>Not closed</option></select></div>
        <div><label htmlFor="p-ow" className="form-label">Entered by</label>
          <select id="p-ow" className="form-select" value={owner} onChange={e => setOwner(e.target.value)}>
            <option value="">Anyone</option>{owners.map(o => <option key={o}>{o}</option>)}</select></div>
        <div className="col-span-2 sm:col-span-1"><label htmlFor="p-q" className="form-label">Search</label>
          <input id="p-q" className="form-input" placeholder="Reason, name…" value={q} onChange={e => setQ(e.target.value)} /></div>
      </div>

      {err && <LoadError message={err} onRetry={load} />}
      {logs === null ? <LoadingRecords /> : shown.length === 0 ? (
        <EmptyState icon={Factory}
          title={logs.length === 0 ? 'No production logs yet' : 'No production logs match these filters'}
          description={logs.length === 0 ? 'Each shift gets one log: ore processed, plant run time and downtime.' : 'Change the dates or clear the filters.'}
          action={canWrite && logs.length === 0 && <Link to="/shift/production/new" className="btn-primary">Log production</Link>} />
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="card py-3"><p className="text-xs text-gray-600">Ore processed</p><p className="text-lg font-bold text-navy">{totals.ore.toFixed(1)} t</p></div>
            <div className="card py-3"><p className="text-xs text-gray-600">Plant run time</p><p className="text-lg font-bold text-navy">{totals.run.toFixed(1)} h</p></div>
            <div className="card py-3"><p className="text-xs text-gray-600">Downtime</p><p className="text-lg font-bold text-navy">{hrs(totals.down)} h</p></div>
          </div>
          <div className="space-y-2">
            {shown.map(l => (
              <Link key={l.id} to={`/shift/production/${l.id}`}
                className="card flex items-center justify-between gap-3 hover:shadow-md transition-shadow">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-xs font-bold text-white bg-navy px-2 py-0.5 rounded-full">{l.shift}</span>
                    <span className="text-sm font-semibold text-navy">{format(parseISO(l.date), 'EEE d MMM yyyy')}</span>
                    <Badge color={STATUS_COLOR[logStatus(l)]}>{logStatus(l)}</Badge>
                    {l._pending && <Badge color="orange">Waiting to send</Badge>}
                  </div>
                  <p className="text-xs text-gray-700">
                    <strong>{Number(l.ore_processed || 0).toFixed(1)} t</strong> ore · <strong>{Number(l.plant_runtime_hrs || 0).toFixed(1)} h</strong> run ·{' '}
                    <strong>{hrs(downtimeMinutes(l.downtime_entries))} h</strong> down{l.created_by ? ` · ${l.created_by}` : ''}
                  </p>
                </div>
                <ChevronRight size={18} className="text-gray-500 shrink-0" />
              </Link>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

// ─── Detail ──────────────────────────────────────────────────────────────────
const STATUS_COLOR = { Draft: 'amber', Submitted: 'blue', Checked: 'blue', Closed: 'green' }

function ProductionDetail() {
  const { id } = useParams()
  const { user } = useAuth()
  const [log, setLog] = useState(undefined)
  const [blocks, setBlocks] = useState([])
  const [washed, setWashed] = useState(null)
  const [target, setTarget] = useState(null)
  const [note, setNote] = useState('')
  const [err, setErr] = useState(''); const [ok, setOk] = useState('')
  const load = useCallback(() => dbSelect('production_logs', { id }).then(({ data }) => setLog(data?.[0] || null)), [id])
  useEffect(() => { load(); dbSelect('mine_blocks').then(({ data }) => setBlocks(data || [])) }, [load])
  useEffect(() => {
    if (!log) return
    dbSelect('washing_entries', { date: log.date }).then(({ data }) => setWashed((data || []).filter(w => w.shift === log.shift).reduce((t, w) => t + Number(w.washed_m3 || 0), 0)))
    dbSelect('site_settings', { key: 'daily_washing_target_m3' }).then(({ data }) => setTarget(data?.[0]?.value ?? null))
  }, [log])
  if (log === undefined) return <LoadingRecords text="Loading record…" />
  if (log === null) return <EmptyState icon={Factory} title="Shift log not found" description="It may have been deleted, or your role cannot see it."
    action={<Link to="/shift/production" className="btn-primary">Back to shift logs</Link>} />
  const down = downtimeMinutes(log.downtime_entries)
  const st = logStatus(log)
  const shiftTarget = target != null ? target / 2 : null
  const below = shiftTarget != null && washed != null && washed < shiftTarget

  async function step(next) {
    setErr(''); setOk('')
    if (!navigator.onLine) { setErr('Checking and closing need a connection.'); return }
    const patch = { status: next }
    if (next === 'Checked') patch.check_note = note || null
    if (next === 'Closed') {
      if (below && !(log.downtime_entries || []).length && !note.trim()) { setErr(`Washing is below the shift target (${washed} of ${shiftTarget} m³). Give a reason before closing.`); return }
      patch.below_target_reason = note || null
    }
    const { error } = await supabase.from('production_logs').update(patch).eq('id', log.id)
    if (error) { setErr(friendlyError(error)); return }
    setOk(next === 'Checked' ? 'Volumes checked.' : 'Shift log closed.'); setNote(''); load()
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <Link to="/shift/production" className="p-2 hover:bg-gray-100 rounded-xl" aria-label="Back"><ArrowLeft size={20} className="text-navy" /></Link>
        <div className="flex-1">
          <h1 className="text-xl font-bold text-navy">{log.shift} shift · {format(parseISO(log.date), 'd MMM yyyy')}</h1>
          <Badge color={STATUS_COLOR[st]}>{st}</Badge>
        </div>
        {st === 'Draft' && can(user, 'production_write') && <Link to={`/shift/production/${log.id}/edit`} className="btn-outline text-sm py-2">Edit draft</Link>}
      </div>
      <SuccessBanner>{ok}</SuccessBanner>
      <div className="card grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
        <div><p className="text-xs text-gray-600">Ore processed</p><p className="text-lg font-bold text-navy">{Number(log.ore_processed || 0).toFixed(1)} t</p></div>
        <div><p className="text-xs text-gray-600">Plant run time</p><p className="text-lg font-bold text-navy">{Number(log.plant_runtime_hrs || 0).toFixed(1)} h</p></div>
        <div><p className="text-xs text-gray-600">Downtime</p><p className="text-lg font-bold text-navy">{hrs(down)} h</p></div>
        <div><p className="text-xs text-gray-600">Washed / target</p><p className={`text-lg font-bold ${below ? 'text-red-700' : 'text-navy'}`}>{washed ?? '—'} / {shiftTarget ?? '—'} m³</p></div>
      </div>
      <div className="card text-sm space-y-1">
        <p><span className="text-gray-600">Manager on shift:</span> {log.manager_on_shift || '—'}</p>
        <p><span className="text-gray-600">Weather:</span> {log.weather || '—'}{log.weather_comment ? ` · ${log.weather_comment}` : ''}</p>
        <p><span className="text-gray-600">Work areas:</span> {(log.work_area_block_ids || []).map(b => blocks.find(x => x.id === b)?.name).filter(Boolean).join(', ') || '—'}</p>
        <p><span className="text-gray-600">Crew on site:</span> {log.crew_on_site ?? '—'}{log.crew_calculated != null && log.crew_on_site !== log.crew_calculated ? ` (attendance ${log.crew_calculated}; ${log.crew_correction_reason})` : ''}</p>
        {log.activities && <p><span className="text-gray-600">Activities:</span> {log.activities}</p>}
        {(log.problems || []).map((p, i) => <p key={i}><span className="text-gray-600">Problem ({p.category}{p.major ? ', major' : ''}):</span> {p.text}</p>)}
      </div>
      <div className="card space-y-2">
        <h3 className="font-bold text-navy text-sm">Downtime</h3>
        {(log.downtime_entries || []).length === 0 ? <p className="text-sm text-gray-600">No downtime recorded.</p> :
          log.downtime_entries.map((d, i) => (
            <div key={i} className="flex justify-between text-sm border-b border-gray-100 last:border-0 py-1.5">
              <span>{d.start_time}–{d.end_time} · {d.what ? `${d.what} · ` : ''}{d.reason}</span>
              <span className="font-semibold">{hrs(Math.max(0, minutesBetween(d.start_time, d.end_time) || 0))} h</span>
            </div>
          ))}
      </div>
      {(log.photos || []).length > 0 && <div className="card"><PhotoField label="Photos" bucket="ops-photos" paths={log.photos} disabled /></div>}
      {((st === 'Submitted' && ['Engineer', 'Manager'].includes(user?.role)) || (st === 'Checked' && user?.role === 'Manager')) && (
        <div className="card space-y-2">
          <h3 className="font-bold text-navy text-sm">{st === 'Submitted' ? 'Engineer: check volumes' : 'Manager: close the shift log'}</h3>
          <Input label={st === 'Submitted' ? 'Check note' : below ? 'Reason washing is below target' : 'Closing note'} value={note} onChange={e => setNote(e.target.value)}
            required={st === 'Checked' && below && !(log.downtime_entries || []).length} />
          {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
          <button onClick={() => step(st === 'Submitted' ? 'Checked' : 'Closed')} className="btn-primary">{st === 'Submitted' ? 'Volumes checked' : 'Close log'}</button>
        </div>
      )}
      <div className="card text-xs text-gray-600 space-y-1">
        <p>Entered by <strong>{log.created_by || '—'}</strong>{log.created_at ? ` on ${format(parseISO(log.created_at), 'd MMM yyyy HH:mm')}` : ''}</p>
        {log.checked_by && <p>Checked by <strong>{log.checked_by}</strong> on {format(parseISO(log.checked_at), 'd MMM yyyy HH:mm')}{log.check_note ? ` · ${log.check_note}` : ''}</p>}
        {log.closed_by && <p>Closed by <strong>{log.closed_by}</strong> on {format(parseISO(log.closed_at), 'd MMM yyyy HH:mm')}{log.below_target_reason ? ` · ${log.below_target_reason}` : ''}</p>}
      </div>
    </div>
  )
}

// ─── Form ────────────────────────────────────────────────────────────────────
function DowntimeEntry({ entry, onChange, onRemove, idx, errors = {}, disabled }) {
  const set = f => e => onChange(idx, { ...entry, [f]: e.target.value })
  const m = minutesBetween(entry.start_time, entry.end_time)
  return (
    <div className="bg-gray-50 rounded-xl p-3 space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-gray-700">Downtime {idx + 1}</span>
        {!disabled && <button type="button" onClick={() => onRemove(idx)} className="text-red-600 p-2" aria-label="Remove downtime"><Trash2 size={16} /></button>}
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Input label="Start" type="time" value={entry.start_time || ''} onChange={set('start_time')} error={errors.start_time} disabled={disabled} />
        <Input label="End" type="time" value={entry.end_time || ''} onChange={set('end_time')} error={errors.end_time} disabled={disabled} />
        <div><p className="form-label">Minutes</p>
          <div className="form-input bg-gray-100 text-gray-700 text-sm flex items-center" aria-live="polite">{m && m > 0 ? m : '—'}</div></div>
      </div>
      <Input label="What stopped" value={entry.what || ''} onChange={set('what')} placeholder="e.g. Trommel, pump 2" disabled={disabled} />
      <Select label="Reason" value={entry.reason || ''} onChange={set('reason')} options={DOWNTIME_REASONS} placeholder="Pick a reason…" error={errors.reason} disabled={disabled} />
    </div>
  )
}

function ProductionForm() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { user } = useAuth()
  const [form, setForm] = useState(undefined)   // undefined = loading, null = not found
  const [existing, setExisting] = useState([])
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [msg, setMsg] = useState('')
  const [blocks, setBlocks] = useState([])
  const staff = useStaff()
  useEffect(() => { dbSelect('mine_blocks').then(({ data }) => setBlocks((data || []).filter(b => b.active).sort((a, b) => a.name.localeCompare(b.name)))) }, [])
  const [crewCalc, setCrewCalc] = useState(null)
  useEffect(() => {
    if (!form?.date || !form?.shift || !navigator.onLine) return
    supabase.rpc('crew_from_attendance', { p_date: form.date, p_shift: form.shift }).then(({ data, error }) => { if (!error) setCrewCalc(data) })
  }, [form?.date, form?.shift])

  useEffect(() => {
    dbSelect('production_logs').then(({ data }) => {
      setExisting(data || [])
      if (id) {
        const rec = (data || []).find(l => l.id === id)
        setForm(rec ? { ...blank(), ...rec, crew_on_site: rec.crew_on_site ?? '', manager_on_shift: rec.manager_on_shift ?? '', weather: rec.weather ?? '', ore_processed: rec.ore_processed ?? '', plant_runtime_hrs: rec.plant_runtime_hrs ?? '', downtime_entries: rec.downtime_entries || [] } : null)
      } else {
        const sh = new URLSearchParams(window.location.search).get('shift')
        setForm({ ...blank(), ...(sh === 'Day' || sh === 'Night' ? { shift: sh } : {}) })
      }
    })
  }, [id])

  // Ask before leaving with unsaved changes
  useEffect(() => {
    if (!dirty) return
    const h = e => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [dirty])

  if (!can(user, 'production_write')) return <EmptyState icon={Factory} title="No access" description="Your role can view production logs but not enter them." />
  if (form === null) return <EmptyState icon={Factory} title="Production log not found" action={<Link to="/shift/production" className="btn-primary">Back</Link>} />
  if (form === undefined) return <LoadingRecords text="Loading form…" />
  if ((form.status || (form.submitted ? 'Submitted' : 'Draft')) !== 'Draft') return <EmptyState icon={Factory} title="This log is submitted and locked" description="Submitted logs cannot be edited."
    action={<Link to={`/shift/production/${form.id}`} className="btn-primary">Open log</Link>} />

  const update = patch => { setForm(p => ({ ...p, ...patch })); setDirty(true) }
  const set = f => e => update({ [f]: e.target.value })
  const down = downtimeMinutes(form.downtime_entries)

  async function save(submit) {
    const errs = validateProductionLog({ ...form, crew_calculated: crewCalc }, { submit, existing })
    setErrors(errs)
    if (Object.keys(errs).length) return
    setSaving(true)
    const record = {
      id: form.id, date: form.date, shift: form.shift,
      manager_on_shift: form.manager_on_shift || null, weather: form.weather || null, weather_comment: form.weather_comment || null,
      work_area_block_ids: form.work_area_block_ids || [],
      crew_on_site: form.crew_on_site === '' ? crewCalc : Number(form.crew_on_site),
      crew_correction_reason: form.crew_correction_reason || null, activities: form.activities || null,
      problems: form.problems || [], photos: form.photos || [], status: submit ? 'Submitted' : 'Draft',
      ore_processed: form.ore_processed === '' ? null : Number(form.ore_processed),
      plant_runtime_hrs: form.plant_runtime_hrs === '' ? null : Number(form.plant_runtime_hrs),
      downtime_entries: form.downtime_entries, submitted: submit,
      created_by: form.created_by || user?.name, created_at: form.created_at || new Date().toISOString(),
    }
    const { error, queued } = await dbUpsert('production_logs', record)
    setSaving(false)
    if (error) { setErrors({ form: friendlyError(error) }); return }
    setDirty(false)
    if (submit) navigate(`/shift/production/${record.id}`, { state: { saved: queued ? 'Saved on this phone. It will send when there is signal.' : 'Production log submitted.' } })
    else { setMsg(queued ? 'Draft saved on this phone. Waiting to send.' : 'Draft saved.'); setTimeout(() => setMsg(''), 4000) }
  }

  function cancel() {
    if (dirty && !window.confirm('Leave without saving? Your changes will be lost.')) return
    navigate('/shift/production')
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <button onClick={cancel} className="p-2 hover:bg-gray-100 rounded-xl" aria-label="Back"><ArrowLeft size={20} className="text-navy" /></button>
        <h1 className="text-xl font-bold text-navy">{id ? 'Edit production log' : 'Log production'}</h1>
      </div>
      <SuccessBanner>{msg}</SuccessBanner>
      {errors.duplicate && (
        <div role="alert" className="card border-amber-300 bg-amber-50 text-sm text-amber-900">
          A log for {errors.duplicate.shift} shift on {format(parseISO(errors.duplicate.date), 'd MMM yyyy')} already exists.{' '}
          <Link to={`/shift/production/${errors.duplicate.id}`} className="font-semibold underline">Open it</Link>
        </div>
      )}

      <div className="card space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <Input label="Date" type="date" value={form.date} max={today()} onChange={set('date')} required error={errors.date} />
          <Select label="Shift" value={form.shift} onChange={set('shift')} options={SHIFT_TYPES} required error={errors.shift} />
        </div>
        <Select label="Manager on shift" value={form.manager_on_shift} onChange={set('manager_on_shift')} required error={errors.manager_on_shift}
          placeholder="Pick from active staff…" options={staff.map(p => ({ value: p.name, label: p.name }))} />
        <div className="grid grid-cols-2 gap-4">
          <Select label="Weather" value={form.weather} onChange={set('weather')} options={WEATHER_OPTIONS} placeholder="Pick…" />
          <Input label="Weather comment" value={form.weather_comment || ''} onChange={set('weather_comment')} />
        </div>
        <div>
          <p className="form-label">Work areas (blocks)</p>
          <div className="flex flex-wrap gap-2">
            {blocks.length === 0 && <p className="text-sm text-gray-600">No blocks yet. The Manager adds them in Gold Room → Blocks & scales, or Engineer under Volumes.</p>}
            {blocks.map(b => {
              const on = (form.work_area_block_ids || []).includes(b.id)
              return <button key={b.id} type="button" aria-pressed={on} onClick={() => update({ work_area_block_ids: on ? form.work_area_block_ids.filter(x => x !== b.id) : [...(form.work_area_block_ids || []), b.id] })}
                className={`px-3 py-2 rounded-xl border-2 text-sm font-semibold ${on ? 'border-navy bg-navy text-white' : 'border-gray-200 text-gray-700'}`}>{b.name}</button>
            })}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <NumberInput label="Crew on site" value={form.crew_on_site} onChange={set('crew_on_site')} min="0" step="1" inputMode="numeric"
            placeholder={crewCalc != null ? String(crewCalc) : ''} error={errors.crew_on_site}
            hint={crewCalc != null ? `From attendance: ${crewCalc}. Leave blank to use it.` : 'Calculated from attendance when online.'} />
          <NumberInput label="Ore processed" suffix="t" value={form.ore_processed} onChange={set('ore_processed')}
            placeholder="0.0" step="0.1" min="0" inputMode="decimal" error={errors.ore_processed} />
        </div>
        {form.crew_on_site !== '' && crewCalc != null && Number(form.crew_on_site) !== crewCalc &&
          <Input label="Why is crew different from attendance?" value={form.crew_correction_reason || ''} onChange={set('crew_correction_reason')} required error={errors.crew_correction_reason} />}
        <NumberInput label="Plant run time" suffix="h" value={form.plant_runtime_hrs} onChange={set('plant_runtime_hrs')}
          placeholder="0.0" step="0.1" min="0" max={SHIFT_HOURS} inputMode="decimal" error={errors.plant_runtime_hrs}
          hint={`Shift is ${SHIFT_HOURS} hours. Run time + downtime: ${(Number(form.plant_runtime_hrs || 0) + down / 60).toFixed(1)} h`} />
      </div>

      <div className="card space-y-3">
        <VoiceTextarea label="Main activities" value={form.activities || ''} onChange={set('activities')} rows={2} />
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-navy text-sm">Problems</h3>
          <button type="button" onClick={() => update({ problems: [...(form.problems || []), { category: '', text: '', major: false }] })}
            className="btn-outline text-xs px-3 py-2 gap-1"><Plus size={14} /> Add problem</button>
        </div>
        {(form.problems || []).map((pr, i) => {
          const setP = patch => update({ problems: form.problems.map((x, k) => k === i ? { ...x, ...patch } : x) })
          return (
            <div key={i} className="bg-gray-50 rounded-xl p-3 space-y-2">
              <div className="flex gap-2 items-start">
                <div className="flex-1"><Select label="Category" value={pr.category} onChange={e => setP({ category: e.target.value })} options={PROBLEM_CATEGORIES}
                  placeholder="Pick…" required error={errors.problems?.[i]?.category} /></div>
                <button type="button" onClick={() => update({ problems: form.problems.filter((_, k) => k !== i) })} className="text-red-600 p-2 mt-6" aria-label="Remove problem"><Trash2 size={16} /></button>
              </div>
              <Input label="What happened" value={pr.text} onChange={e => setP({ text: e.target.value })} required error={errors.problems?.[i]?.text} />
              {pr.category === 'breakdown' && <label className="flex gap-2 items-center text-sm"><input type="checkbox" className="w-5 h-5" checked={!!pr.major}
                onChange={e => setP({ major: e.target.checked })} /> Major breakdown (photo required)</label>}
            </div>
          )
        })}
        <PhotoField label="Photos" bucket="ops-photos" folder="shift-logs" paths={form.photos || []} onChange={p => update({ photos: p })} error={errors.photos}
          required={(form.problems || []).some(pr => pr.category === 'safety' || (pr.category === 'breakdown' && pr.major))} />
      </div>

      <div className="card space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-navy text-sm">Downtime · {hrs(down)} h</h3>
          <button type="button" onClick={() => update({ downtime_entries: [...form.downtime_entries, { what: '', start_time: '', end_time: '', reason: '' }] })}
            className="btn-outline text-xs px-3 py-2 gap-1"><Plus size={14} /> Add downtime</button>
        </div>
        {form.downtime_entries.map((e, i) => (
          <DowntimeEntry key={i} entry={e} idx={i} errors={errors.downtime?.[i]}
            onChange={(idx, val) => update({ downtime_entries: form.downtime_entries.map((d, k) => k === idx ? val : d) })}
            onRemove={idx => update({ downtime_entries: form.downtime_entries.filter((_, k) => k !== idx) })} />
        ))}
        {form.downtime_entries.length === 0 && <p className="text-sm text-gray-600 text-center py-2">No downtime this shift.</p>}
      </div>

      {errors.form && <p role="alert" className="text-sm text-red-700 bg-red-50 rounded-xl px-3 py-2">{errors.form}</p>}
      <div className="flex gap-3 pb-2">
        <button onClick={cancel} className="btn-outline flex-1">Cancel</button>
        <button onClick={() => save(false)} disabled={saving} className="btn-outline flex-1">Save draft</button>
        <button onClick={() => save(true)} disabled={saving} className="btn-primary flex-1">{saving ? 'Saving…' : 'Submit'}</button>
      </div>
    </div>
  )
}

function DetailWithBanner() {
  const { state } = useLocation()
  return <div className="space-y-4">{state?.saved && <SuccessBanner>{state.saved}</SuccessBanner>}<ProductionDetail /></div>
}

export default function ProductionLog() {
  return (
    <Routes>
      <Route index element={<ProductionList />} />
      <Route path="new" element={<ProductionForm />} />
      <Route path=":id" element={<DetailWithBanner />} />
      <Route path=":id/edit" element={<ProductionForm />} />
    </Routes>
  )
}
