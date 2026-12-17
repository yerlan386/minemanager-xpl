// Daily machine log, hire hours and pre-start checks.
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { format, subDays } from 'date-fns'
import { Download, Plus } from 'lucide-react'
import { useRows } from '../../hooks/useRows'
import { opsInsert } from '../../lib/ops'
import { today } from '../../lib/validate'
import { exportCsv } from '../../lib/exportCsv'
import { Input, Select, NumberInput } from '../../components/ui/FormField'
import { PhotoField } from '../../components/ui/PhotoField'
import { Badge } from '../../components/ui/Badge'
import { EmptyState } from '../../components/ui/EmptyState'
import { LoadingRecords, LoadError, SuccessBanner } from '../../components/ui/States'
import { SHIFT_TYPES } from '../../data/constants'
import { useFleetRole, ErrorBox, num, fmt, money, Table, checklistFor, CRITICAL } from './common'
import { DateText } from '../../components/ui/DateText'

const blankLog = () => ({ date: today(), shift: 'Day', equipment_id: '', operator: '', start_meter: '', end_meter: '', planned_hours: '12', downtime_hours: '0',
  fuel_added_l: '', loads: '', work_done: '', fault_noticed: '', meter_photo: [] })

/** Same rules as the server (machine_log_calc). */
export function validateMachineLog(r, { logs = [], machine } = {}) {
  const e = {}
  if (!r.date) e.date = 'Date is required.'; else if (r.date > today()) e.date = 'Date cannot be in the future.'
  if (!r.equipment_id) e.equipment_id = 'Pick the machine.'
  if (!String(r.operator).trim()) e.operator = 'Operator is required.'
  if (r.start_meter === '') e.start_meter = 'Start meter is required.'
  if (r.end_meter === '') e.end_meter = 'End meter is required.'
  const s = Number(r.start_meter), en = Number(r.end_meter), planned = Number(r.planned_hours || 0), down = Number(r.downtime_hours || 0)
  if (r.start_meter !== '' && s < 0) e.start_meter = 'Meter cannot be negative.'
  if (r.end_meter !== '' && r.start_meter !== '' && en < s) e.end_meter = `End meter is below start meter (${s}).`
  const prev = logs.filter(l => l.equipment_id === r.equipment_id && (l.date < r.date || (l.date === r.date && l.shift < r.shift)))
  const last = prev.length ? Math.max(...prev.map(l => Number(l.end_meter))) : null
  if (!e.start_meter && last !== null && s < last) e.start_meter = `Lower than the last reading (${last}). Check the meter.`
  if (planned < 0 || planned > 24) e.planned_hours = 'Planned hours must be 0 to 24.'
  if (down < 0) e.downtime_hours = 'Downtime cannot be negative.'
  else if (down > planned) e.downtime_hours = `Downtime cannot be more than the planned ${planned} hours.`
  const hours = !e.end_meter && r.end_meter !== '' && r.start_meter !== '' ? en - s : null
  if (hours !== null && !e.downtime_hours && hours + down > planned) e.end_meter = `Hours worked (${hours}) plus downtime cannot be more than the planned ${planned} hours.`
  const other = logs.filter(l => l.equipment_id === r.equipment_id && l.date === r.date && l.shift !== r.shift).reduce((t, l) => t + Number(l.hours_worked || 0), 0)
  if (hours !== null && !e.end_meter && other + hours > 24) e.end_meter = `Day plus night hours would be ${other + hours}: more than 24 in one day.`
  if (r.fuel_added_l !== '' && Number(r.fuel_added_l) < 0) e.fuel_added_l = 'Fuel cannot be negative.'
  if (r.loads !== '' && (Number(r.loads) < 0 || !Number.isInteger(Number(r.loads)))) e.loads = 'Loads must be a whole number, zero or more.'
  const dup = logs.find(l => l.equipment_id === r.equipment_id && l.date === r.date && l.shift === r.shift)
  if (dup) e.duplicate = dup
  return e
}

export function hireCost(machine, shift, hours) {
  if (!machine || machine.ownership !== 'Hired' || hours === null) return null
  if (machine.paid_per === 'Hour') return hours * Number((shift === 'Night' && Number(machine.night_rate) > 0 ? machine.night_rate : machine.day_rate) || 0)
  if (machine.paid_per === 'Shift') return hours > 0 ? Number(machine.shift_rate || 0) : 0
  if (machine.paid_per === 'Day') return shift === 'Day' ? Number(machine.day_rate || 0) : 0
  return null
}

export function MachineLogs() {
  const { canWrite } = useFleetRole()
  const eq = useRows('equipment', { order: 'id', ascending: true })
  const logs = useRows('equipment_daily_log', { order: 'date' })
  const [f, setF] = useState(blankLog()); const [open, setOpen] = useState(false)
  const [errs, setErrs] = useState({}); const [err, setErr] = useState(''); const [ok, setOk] = useState('')
  const [from, setFrom] = useState(format(subDays(new Date(), 14), 'yyyy-MM-dd')); const [to, setTo] = useState(today()); const [mach, setMach] = useState('')
  const set = k => e => setF(p => ({ ...p, [k]: e.target.value }))

  const machine = (eq.rows || []).find(m => m.id === f.equipment_id)
  const lastEnd = useMemo(() => {
    const prev = (logs.rows || []).filter(l => l.equipment_id === f.equipment_id)
    return prev.length ? Math.max(...prev.map(l => Number(l.end_meter))) : machine?.current_meter ?? null
  }, [logs.rows, f.equipment_id, machine])
  const hours = f.start_meter !== '' && f.end_meter !== '' && Number(f.end_meter) >= Number(f.start_meter) ? Number(f.end_meter) - Number(f.start_meter) : null
  const cost = hireCost(machine, f.shift, hours)
  const fph = hours > 0 && Number(f.fuel_added_l) > 0 ? Number(f.fuel_added_l) / hours : null

  async function save() {
    const e = validateMachineLog(f, { logs: logs.rows || [], machine }); setErrs(e); setErr(''); setOk('')
    if (Object.keys(e).length) return
    try {
      await opsInsert('equipment_daily_log', { date: f.date, shift: f.shift, equipment_id: f.equipment_id, operator: f.operator.trim(),
        start_meter: Number(f.start_meter), end_meter: Number(f.end_meter), planned_hours: Number(f.planned_hours), downtime_hours: Number(f.downtime_hours || 0),
        fuel_added_l: num(f.fuel_added_l), loads: num(f.loads), work_done: f.work_done || null, fault_noticed: f.fault_noticed || null, meter_photo: f.meter_photo[0] || null })
      setOk(Number(f.fuel_added_l) > 0 ? 'Machine log saved. The fuel was also recorded as a fuel issue.' : 'Machine log saved.')
      setF(blankLog()); setOpen(false); logs.reload(); eq.reload()
    } catch (x) { setErr(x.message) }
  }

  if (eq.rows === null || logs.rows === null) return <LoadingRecords />
  const shown = logs.rows.filter(l => l.date >= from && l.date <= to && (!mach || l.equipment_id === mach))
  const name = id => id
  return (
    <div className="space-y-4">
      <SuccessBanner>{ok}</SuccessBanner>
      {logs.err && <LoadError message={logs.err} onRetry={logs.reload} />}
      {canWrite && !open && <button onClick={() => { setOpen(true); setF(blankLog()) }} className="btn-primary gap-1.5"><Plus size={16} /> New machine log</button>}
      {open && (
        <div className="card space-y-3">
          <h3 className="font-bold text-navy">Daily machine log</h3>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Input label="Date" type="date" required max={today()} value={f.date} onChange={set('date')} error={errs.date} />
            <Select label="Shift" required options={SHIFT_TYPES} value={f.shift} onChange={set('shift')} />
            <Select label="Machine" required placeholder="Pick machine" options={eq.rows.filter(m => m.status !== 'Off site').map(m => ({ value: m.id, label: `${m.id} · ${m.type}` }))}
              value={f.equipment_id} onChange={e => setF(p => ({ ...p, equipment_id: e.target.value, start_meter: p.start_meter || '' }))} error={errs.equipment_id} />
            <Input label="Operator" required value={f.operator} onChange={set('operator')} error={errs.operator} />
            <NumberInput label="Start meter" required value={f.start_meter} onChange={set('start_meter')} error={errs.start_meter} hint={lastEnd !== null ? `Last reading ${fmt(lastEnd)}` : undefined} />
            <NumberInput label="End meter" required value={f.end_meter} onChange={set('end_meter')} error={errs.end_meter} />
            <NumberInput label="Planned hours" max="24" value={f.planned_hours} onChange={set('planned_hours')} error={errs.planned_hours} />
            <NumberInput label="Downtime" suffix="h" value={f.downtime_hours} onChange={set('downtime_hours')} error={errs.downtime_hours} />
            <NumberInput label="Fuel added" suffix="L" value={f.fuel_added_l} onChange={set('fuel_added_l')} error={errs.fuel_added_l} />
            <NumberInput label="Loads moved" step="1" value={f.loads} onChange={set('loads')} error={errs.loads} />
            <Input label="Task done" value={f.work_done} onChange={set('work_done')} />
            <Input label="Fault noticed" value={f.fault_noticed} onChange={set('fault_noticed')} />
          </div>
          <div className="grid grid-cols-3 gap-3 bg-slate rounded-xl p-3 text-sm" aria-live="polite">
            <div><p className="text-gray-600">Hours worked</p><p className="text-lg font-bold text-navy">{hours === null ? '—' : `${fmt(hours)} h`}</p></div>
            <div><p className="text-gray-600">Hire cost</p><p className="text-lg font-bold text-navy">{machine?.ownership === 'Hired' ? money(cost) : 'Owned'}</p></div>
            <div><p className="text-gray-600">Fuel per hour</p><p className="text-lg font-bold text-navy">{fph === null ? '—' : `${fph.toFixed(1)} L/h`}</p></div>
          </div>
          <PhotoField label="Meter photo" folder="meters" bucket="ops-photos" paths={f.meter_photo} onChange={p => setF(x => ({ ...x, meter_photo: p.slice(-1) }))} />
          {errs.duplicate && <p className="text-sm text-red-700">There is already a log for {f.equipment_id} on this date and shift. <Link className="underline font-semibold" to={`/fleet/machine/${f.equipment_id}`}>Open the machine</Link></p>}
          <ErrorBox>{err}</ErrorBox>
          <div className="flex gap-2"><button onClick={save} className="btn-primary flex-1">Save log</button><button onClick={() => setOpen(false)} className="btn-outline">Cancel</button></div>
        </div>
      )}
      <div className="card grid grid-cols-2 sm:grid-cols-4 gap-3 items-end">
        <div><label htmlFor="ml-from" className="form-label">From</label><input id="ml-from" type="date" className="form-input" value={from} max={to} onChange={e => setFrom(e.target.value)} /></div>
        <div><label htmlFor="ml-to" className="form-label">To</label><input id="ml-to" type="date" className="form-input" value={to} min={from} onChange={e => setTo(e.target.value)} /></div>
        <div><label htmlFor="ml-m" className="form-label">Machine</label><select id="ml-m" className="form-select" value={mach} onChange={e => setMach(e.target.value)}>
          <option value="">All</option>{eq.rows.map(m => <option key={m.id}>{m.id}</option>)}</select></div>
        <button disabled={!shown.length} className="btn-outline gap-1.5" onClick={() => exportCsv(`machine-logs-${from}-to-${to}`, [
          { key: 'date', label: 'Date' }, { key: 'shift', label: 'Shift' }, { key: 'equipment_id', label: 'Machine' }, { key: 'operator', label: 'Operator' },
          { key: 'start_meter', label: 'Start' }, { key: 'end_meter', label: 'End' }, { key: 'hours_worked', label: 'Hours' }, { key: 'downtime_hours', label: 'Downtime h' },
          { key: 'fuel_added_l', label: 'Fuel L' }, { key: 'fuel_per_hour', label: 'L/h' }, { key: 'expected_cost', label: 'Hire cost' }, { key: 'work_done', label: 'Task' }], shown)}><Download size={16} /> Export</button>
      </div>
      {shown.length === 0 ? <EmptyState title={logs.rows.length ? 'No logs in these dates' : 'No machine logs yet'} description="Each machine gets one log per shift." /> : (
        <Table head={['Date', 'Shift', 'Machine', 'Operator', { l: 'Meter', r: 1 }, { l: 'Hours', r: 1 }, { l: 'Fuel', r: 1 }, { l: 'Hire cost', r: 1 }, '']}>
          {shown.map(l => <tr key={l.id} className="border-t">
            <td className="p-2"><DateText iso={l.date} /></td><td className="p-2">{l.shift}</td><td className="p-2"><Link to={`/fleet/machine/${l.equipment_id}`} className="underline text-navy">{name(l.equipment_id)}</Link></td>
            <td className="p-2">{l.operator}</td><td className="p-2 text-right">{fmt(l.start_meter)}→{fmt(l.end_meter)}</td><td className="p-2 text-right font-semibold">{fmt(l.hours_worked)}</td>
            <td className="p-2 text-right">{l.fuel_added_l ? `${fmt(l.fuel_added_l)} L · ${fmt(l.fuel_per_hour)} L/h` : '—'}</td>
            <td className="p-2 text-right">{l.expected_cost != null ? money(l.expected_cost) : '—'}</td>
            <td className="p-2">{l.fuel_jump && <Badge color="amber">Fuel jump</Badge>}{l.fault_noticed && <Badge color="red" className="ml-1">Fault</Badge>}</td></tr>)}
        </Table>
      )}
    </div>
  )
}

export function HireHours() {
  const eq = useRows('equipment', { order: 'id', ascending: true })
  const logs = useRows('equipment_daily_log', { order: 'date' })
  const [from, setFrom] = useState(format(new Date(), 'yyyy-MM-01')); const [to, setTo] = useState(today())
  if (eq.rows === null || logs.rows === null) return <LoadingRecords />
  const hired = eq.rows.filter(m => m.ownership === 'Hired')
  const rows = hired.map(m => {
    const l = logs.rows.filter(x => x.equipment_id === m.id && x.date >= from && x.date <= to)
    return { ...m, hours: l.reduce((s, x) => s + Number(x.hours_worked || 0), 0), cost: l.reduce((s, x) => s + Number(x.expected_cost || 0), 0), shifts: l.length }
  })
  return (
    <div className="space-y-3">
      <div className="card grid grid-cols-2 gap-3">
        <div><label htmlFor="hh-from" className="form-label">From</label><input id="hh-from" type="date" className="form-input" value={from} max={to} onChange={e => setFrom(e.target.value)} /></div>
        <div><label htmlFor="hh-to" className="form-label">To</label><input id="hh-to" type="date" className="form-input" value={to} min={from} onChange={e => setTo(e.target.value)} /></div>
      </div>
      {rows.length === 0 ? <EmptyState title="No hired machines" description="Mark a machine as Hired in the register to track hire hours." /> :
        <Table head={['Machine', 'Supplier', 'Rate', { l: 'Shifts', r: 1 }, { l: 'Hours', r: 1 }, { l: 'Expected cost', r: 1 }]}
          foot={<tfoot><tr className="border-t font-semibold"><td className="p-2" colSpan={4}>Total</td><td className="p-2 text-right">{fmt(rows.reduce((s, r) => s + r.hours, 0))}</td><td className="p-2 text-right">{money(rows.reduce((s, r) => s + r.cost, 0))}</td></tr></tfoot>}>
          {rows.map(r => <tr key={r.id} className="border-t"><td className="p-2">{r.id} · {r.type}</td><td className="p-2">{r.contractor}</td>
            <td className="p-2">{money(r.paid_per === 'Shift' ? r.shift_rate : r.day_rate)}/{(r.paid_per || '').toLowerCase()}</td><td className="p-2 text-right">{r.shifts}</td>
            <td className="p-2 text-right">{fmt(r.hours)}</td><td className="p-2 text-right font-semibold">{money(r.cost)}</td></tr>)}
        </Table>}
    </div>
  )
}

// ---------------------------------------------------------------------------
export function validatePrestart(c) {
  const e = {}
  if (!c.equipment_id) e.equipment_id = 'Pick the machine.'
  if (!String(c.operator).trim()) e.operator = 'Operator is required.'
  if (c.date > today()) e.date = 'Date cannot be in the future.'
  const missing = c.items.filter(i => i.ok === null)
  if (missing.length) e.items = `Answer every item (${missing.map(i => i.item).join(', ')}).`
  else if (c.items.some(i => i.ok === false && !String(i.note || '').trim())) e.items = 'Say what is wrong with each failed item.'
  return e
}

export function Prestart() {
  const { canWrite } = useFleetRole()
  const eq = useRows('equipment', { order: 'id', ascending: true })
  const list = useRows('prestart_checks', { order: 'created_at' })
  const [c, setC] = useState({ date: today(), shift: 'Day', equipment_id: '', operator: '', items: [] })
  const [errs, setErrs] = useState({}); const [err, setErr] = useState(''); const [ok, setOk] = useState('')
  const pick = id => { const m = eq.rows.find(x => x.id === id); setC(p => ({ ...p, equipment_id: id, items: m ? checklistFor(m.type).map(item => ({ item, ok: null, note: '' })) : [] })) }
  const setItem = (i, patch) => setC(p => ({ ...p, items: p.items.map((x, j) => j === i ? { ...x, ...patch } : x) }))
  async function save() {
    const e = validatePrestart(c); setErrs(e); setErr(''); setOk('')
    if (Object.keys(e).length) return
    try {
      await opsInsert('prestart_checks', { date: c.date, shift: c.shift, equipment_id: c.equipment_id, operator: c.operator.trim(), items: c.items })
      const failed = c.items.filter(i => !i.ok)
      setOk(!failed.length ? 'Pre-start passed.' : failed.some(i => CRITICAL.includes(i.item))
        ? `Safety item failed: a job card was opened and ${c.equipment_id} is marked Down.` : 'Saved. A job card was opened for the failed items.')
      setC({ date: today(), shift: 'Day', equipment_id: '', operator: '', items: [] }); list.reload()
    } catch (x) { setErr(x.message) }
  }
  if (eq.rows === null || list.rows === null) return <LoadingRecords />
  return (
    <div className="space-y-4">
      <SuccessBanner>{ok}</SuccessBanner>
      {canWrite && (
        <div className="card space-y-3">
          <h3 className="font-bold text-navy">Pre-start check</h3>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Input label="Date" type="date" max={today()} value={c.date} onChange={e => setC(p => ({ ...p, date: e.target.value }))} error={errs.date} />
            <Select label="Shift" options={SHIFT_TYPES} value={c.shift} onChange={e => setC(p => ({ ...p, shift: e.target.value }))} />
            <Select label="Machine" required placeholder="Pick machine" options={eq.rows.map(m => ({ value: m.id, label: `${m.id} · ${m.type}` }))} value={c.equipment_id} onChange={e => pick(e.target.value)} error={errs.equipment_id} />
            <Input label="Operator" required value={c.operator} onChange={e => setC(p => ({ ...p, operator: e.target.value }))} error={errs.operator} />
          </div>
          {c.items.length > 0 && <ul className="divide-y border rounded-xl">{c.items.map((it, i) => (
            <li key={it.item} className="p-2 flex flex-wrap items-center gap-2 text-sm">
              <span className="flex-1 min-w-[8rem] font-semibold">{it.item}{CRITICAL.includes(it.item) && <span className="ml-1 text-xs text-red-700">(safety)</span>}</span>
              <button type="button" aria-pressed={it.ok === true} onClick={() => setItem(i, { ok: true, note: '' })} className={`px-3 py-1 rounded-lg border ${it.ok === true ? 'bg-green-600 text-white border-green-600' : ''}`}>OK</button>
              <button type="button" aria-pressed={it.ok === false} onClick={() => setItem(i, { ok: false })} className={`px-3 py-1 rounded-lg border ${it.ok === false ? 'bg-red-600 text-white border-red-600' : ''}`}>Fail</button>
              {it.ok === false && <input className="form-input py-1 w-full sm:w-64" placeholder="What is wrong?" aria-label={`What is wrong with ${it.item}`} value={it.note} onChange={e => setItem(i, { note: e.target.value })} />}
            </li>))}</ul>}
          {errs.items && <p className="text-sm text-red-700">{errs.items}</p>}
          <ErrorBox>{err}</ErrorBox>
          <button onClick={save} disabled={!c.items.length} className="btn-primary">Save check</button>
        </div>
      )}
      {list.rows.length === 0 ? <EmptyState title="No pre-start checks yet" /> : (
        <Table head={['Date', 'Shift', 'Machine', 'Operator', 'Result']}>
          {list.rows.map(p => <tr key={p.id} className="border-t"><td className="p-2"><DateText iso={p.date} /></td><td className="p-2">{p.shift}</td><td className="p-2">{p.equipment_id}</td><td className="p-2">{p.operator}</td>
            <td className="p-2">{!p.failed_items?.length ? <Badge color="green">Passed</Badge> : <>
              <Badge color={p.critical_fail ? 'red' : 'amber'}>Failed: {p.failed_items.join(', ')}</Badge>
              {p.job_card_id && <Link to={`/fleet/condition/jobs/${p.job_card_id}`} className="ml-2 underline text-navy text-xs">job card</Link>}</>}</td></tr>)}
        </Table>
      )}
    </div>
  )
}
