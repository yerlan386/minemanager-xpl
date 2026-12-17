// Yellow fleet hour log, laid out like the Daily Log sheet of the Njeni Equipment Tracker:
// one row per machine per day - day hours, night hours, shifts (tippers), downtime, work done / area,
// rates from the register and the equipment cost for the day.
import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { FormActions } from '../../components/ui/FormActions'
import { Link } from 'react-router-dom'
import { Plus } from 'lucide-react'
import { useRows } from '../../hooks/useRows'
import { opsInsert } from '../../lib/ops'
import { today } from '../../lib/validate'
import { Input, Select, NumberInput } from '../../components/ui/FormField'
import { EmptyState } from '../../components/ui/EmptyState'
import { LoadingRecords, LoadError, SuccessBanner } from '../../components/ui/States'
import { PeriodFilter } from '../../components/ui/PeriodFilter'
import { SummaryCards } from '../../components/ui/SummaryCards'
import { DateText } from '../../components/ui/DateText'
import { defaultFrom, showDate } from '../../lib/dates'
import { useFleetRole, ErrorBox, fmt, money, Table, Parts } from './common'
import { dayCost, dailyRows, contractorOf, sumBy } from './tracker'

const blank = () => ({ date: today(), equipment_id: '', day: '', night: '', shifts: '', downtime: '', work_done: '', operator: '', notes: '' })
const n = v => Number(v || 0)
/** Rows grouped by date, newest first (already sorted that way). */
const byDay = rows => { const m = new Map(); for (const r of rows) { if (!m.has(r.date)) m.set(r.date, []); m.get(r.date).push(r) } return [...m] }
/** Rates: blank when not used, "—" for owned machines, so the list is not full of $0.00. */
const rate = (r, v) => (r.ownership === 'Owned' ? '—' : Number(v) > 0 ? money(v) : '')

/** Same limits as the server (machine_log_calc). */
export function validateHourLog(r, { logs = [], machine } = {}) {
  const e = {}
  if (!r.date) e.date = 'Date is required.'; else if (r.date > today()) e.date = 'Date cannot be in the future.'
  if (!r.equipment_id) e.equipment_id = 'Pick the machine.'
  for (const k of ['day', 'night', 'shifts', 'downtime']) if (r[k] !== '' && Number(r[k]) < 0) e[k] = 'Cannot be negative.'
  if (!e.day && n(r.day) > 24) e.day = 'Day hours cannot be more than 24.'
  if (!e.night && n(r.night) > 24) e.night = 'Night hours cannot be more than 24.'
  if (!e.shifts && n(r.shifts) > 3) e.shifts = 'No more than 3 shifts in a day.'
  if (!e.day && !e.night && n(r.day) + n(r.night) > 24) e.night = `Day plus night hours would be ${n(r.day) + n(r.night)}: more than 24 in one day.`
  if (!e.downtime && n(r.day) + n(r.night) + n(r.downtime) > 24) e.downtime = 'Hours plus downtime cannot be more than 24.'
  if (!n(r.day) && !n(r.night) && !n(r.shifts) && !n(r.downtime)) e.day = machine?.paid_per === 'Shift' ? 'Enter the shifts worked (or hours).' : 'Enter day hours, night hours, shifts or downtime.'
  const same = logs.filter(l => l.equipment_id === r.equipment_id && l.date === r.date)
  if (same.some(l => l.shift === 'Day') && (n(r.day) || n(r.shifts) || n(r.downtime))) e.duplicate = 'Day'
  if (same.some(l => l.shift === 'Night') && n(r.night)) e.duplicate = 'Night'
  return e
}

export function HourLog() {
  const { canWrite } = useFleetRole()
  const eq = useRows('equipment', { order: 'id', ascending: true })
  const logs = useRows('equipment_daily_log', { order: 'date' })
  const [f, setF] = useState(null)
  const [errs, setErrs] = useState({}); const [err, setErr] = useState(''); const [ok, setOk] = useState('')
  const [from, setFrom] = useState(defaultFrom()); const [to, setTo] = useState(today())
  const [mach, setMach] = useState(''); const [con, setCon] = useState('')
  const set = k => e => setF(p => ({ ...p, [k]: e.target.value }))
  // "Log machine hours" on the Dashboard opens the form straight away (?new=1)
  const [params, setParams] = useSearchParams()
  useEffect(() => {
    if (params.get('new') && canWrite) { setF(blank()); setErrs({}); setParams({}, { replace: true }) }
  }, [params, canWrite, setParams])

  const machine = f && (eq.rows || []).find(m => m.id === f.equipment_id)
  const daily = useMemo(() => dailyRows(logs.rows || [], eq.rows || []), [logs.rows, eq.rows])

  async function save() {
    const e = validateHourLog(f, { logs: logs.rows || [], machine }); setErrs(e); setErr(''); setOk('')
    if (Object.keys(e).length) return
    const base = { date: f.date, equipment_id: f.equipment_id, operator: f.operator.trim() || null, work_done: f.work_done.trim() || null, fault_noticed: f.notes.trim() || null }
    const plan = h => Math.min(24, Math.max(12, h))
    try {
      if (n(f.day) || n(f.shifts) || n(f.downtime) || !n(f.night)) {
        await opsInsert('equipment_daily_log', { ...base, shift: 'Day', hours_worked: n(f.day), downtime_hours: n(f.downtime),
          shifts: f.shifts === '' ? null : n(f.shifts), planned_hours: plan(n(f.day) + n(f.downtime)) })
      }
      if (n(f.night)) {
        await opsInsert('equipment_daily_log', { ...base, shift: 'Night', hours_worked: n(f.night), downtime_hours: 0,
          shifts: f.shifts === '' ? null : 0, planned_hours: plan(n(f.night)) })
      }
      setOk(`Hours saved for ${f.equipment_id} on ${showDate(f.date)}.`); setF(null); logs.reload()
    } catch (x) { setErr(x.message); logs.reload() }
  }

  if (eq.rows === null || logs.rows === null) return <LoadingRecords />
  const contractors = [...new Set(eq.rows.map(contractorOf))].sort()
  const shown = daily.filter(r => r.date >= from && r.date <= to && (!mach || r.equipment_id === mach) && (!con || r.contractor === con))
  const preview = machine ? dayCost(machine, { day: f.day, night: f.night, shifts: f.shifts === '' && machine.paid_per === 'Shift' ? (n(f.day) + n(f.night) > 0 ? (n(f.day) > 0) + (n(f.night) > 0) : 0) : f.shifts }) : null
  return (
    <div className="space-y-4">
      <SuccessBanner>{ok}</SuccessBanner>
      {logs.err && <LoadError message={logs.err} onRetry={logs.reload} />}
      {canWrite && !f && <button onClick={() => { setF(blank()); setErrs({}) }} className="btn-primary gap-1.5 w-full sm:w-auto"><Plus size={18} /> Log hours</button>}
      {f && (
        <div className="card space-y-3">
          <h3 className="font-bold text-navy">Hour log: one row per machine per day</h3>
          <p className="text-sm text-gray-600">Excavators and loaders: fill day hours and night hours. Tippers: fill shifts only.</p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Input label="Date" type="date" required max={today()} value={f.date} onChange={set('date')} error={errs.date} />
            <Select label="Equipment ID" required placeholder="Pick machine" options={eq.rows.filter(m => m.status !== 'Off site').map(m => ({ value: m.id, label: `${m.id} · ${m.description || m.type}` }))}
              value={f.equipment_id} onChange={set('equipment_id')} error={errs.equipment_id} />
            <div><p className="form-label">Type</p><p className="py-2 text-sm font-semibold">{machine?.type || '—'}</p></div>
            <div><p className="form-label">Contractor / owner</p><p className="py-2 text-sm font-semibold">{machine ? contractorOf(machine) : '—'}</p></div>
            <NumberInput label="Day hours" suffix="h" max="24" value={f.day} onChange={set('day')} error={errs.day} />
            <NumberInput label="Night hours" suffix="h" max="24" value={f.night} onChange={set('night')} error={errs.night} />
            <NumberInput label="Shifts (tippers)" max="3" value={f.shifts} onChange={set('shifts')} error={errs.shifts} />
            <NumberInput label="Downtime hours" suffix="h" max="24" value={f.downtime} onChange={set('downtime')} error={errs.downtime} />
            <Input label="Work done / area" value={f.work_done} onChange={set('work_done')} placeholder="e.g. Pit 1 - digging pay gravel" />
            <Input label="Operator (optional)" value={f.operator} onChange={set('operator')} />
            <Input label="Notes" value={f.notes} onChange={set('notes')} />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate rounded-xl p-3 text-sm" aria-live="polite">
            <div><p className="text-gray-600">Day rate</p><p className="font-bold text-navy">{machine ? money(machine.day_rate) : '—'}</p></div>
            <div><p className="text-gray-600">Night rate</p><p className="font-bold text-navy">{machine ? money(machine.night_rate) : '—'}</p></div>
            <div><p className="text-gray-600">Shift rate</p><p className="font-bold text-navy">{machine ? money(machine.shift_rate) : '—'}</p></div>
            <div><p className="text-gray-600">Equipment cost for the day</p><p className="text-lg font-bold text-navy">{preview === null ? '—' : machine.ownership === 'Hired' ? money(preview) : `${money(0)} (owned)`}</p></div>
          </div>
          {errs.duplicate && <p className="text-sm text-red-700">{f.equipment_id} already has {errs.duplicate.toLowerCase()} hours on {f.date}. <Link className="underline font-semibold" to={`/fleet/machine/${f.equipment_id}`}>Open the machine</Link></p>}
          <ErrorBox>{err}</ErrorBox>
          <FormActions onSave={save} saveLabel="Save hours" onCancel={() => setF(null)} />
        </div>
      )}
      {!f && <ErrorBox>{err}</ErrorBox>}
      <PeriodFilter id="hl" from={from} to={to} setFrom={setFrom} setTo={setTo}>
        <div><label htmlFor="hl-m" className="form-label">Equipment</label><select id="hl-m" className="form-select" value={mach} onChange={e => setMach(e.target.value)}>
          <option value="">All</option>{eq.rows.map(m => <option key={m.id}>{m.id}</option>)}</select></div>
        <div><label htmlFor="hl-c" className="form-label">Contractor / owner</label><select id="hl-c" className="form-select" value={con} onChange={e => setCon(e.target.value)}>
          <option value="">All</option>{contractors.map(c => <option key={c}>{c}</option>)}</select></div>
      </PeriodFilter>
      <SummaryCards items={[
        { label: 'Machine hours', value: `${fmt(sumBy(shown, 'day') + sumBy(shown, 'night'))} h`, sub: `Day ${fmt(sumBy(shown, 'day'))} h · night ${fmt(sumBy(shown, 'night'))} h` },
        { label: 'Tipper shifts', value: fmt(sumBy(shown, 'shifts')) },
        { label: 'Downtime', value: `${fmt(sumBy(shown, 'downtime'))} h` },
        { label: 'Hire cost', value: money(sumBy(shown, 'cost')), sub: `${new Set(shown.map(r => r.date)).size} days · ${new Set(shown.map(r => r.equipment_id)).size} machines` },
      ]} />
      {shown.length === 0 ? <EmptyState title={logs.rows.length ? 'No hours in these dates' : 'No hours logged yet'} description="Fill one row per machine every evening. The cost for the day works itself out." /> : (
        <Table rows={shown} cardFoot={`Total: ${fmt(sumBy(shown, 'day') + sumBy(shown, 'night'))} h · ${fmt(sumBy(shown, 'shifts'))} shifts · ${money(sumBy(shown, 'cost'))}`}
          cards={r => ({ title: <><DateText iso={r.date} /> · {r.equipment_id}</>, sub: <Parts items={[r.type, r.contractor]} />,
            value: r.ownership === 'Owned' ? 'Owned' : money(r.cost),
            lines: [['Hours', r.day || r.night ? `${fmt(r.day + r.night)} h` : null], ['Shifts', r.shifts ? fmt(r.shifts) : null], ['Downtime', r.downtime ? `${fmt(r.downtime)} h` : null], ['Work done', r.work.join('; ')], ['Notes', r.notes.join('; ')]] })}
          exportName="hour-log" head={['Date', 'Equipment ID', 'Type', 'Contractor / owner', { l: 'Day hours', r: 1 }, { l: 'Night hours', r: 1 }, { l: 'Shifts', r: 1 }, { l: 'Downtime h', r: 1 },
          'Work done / area', { l: 'Day rate', r: 1 }, { l: 'Night rate', r: 1 }, { l: 'Shift rate', r: 1 }, { l: 'Cost for the day', r: 1 }, 'Notes']}
          foot={<tfoot><tr className="border-t font-semibold bg-slate"><td className="p-2" colSpan={4}>TOTALS</td>
            <td className="p-2 text-right">{fmt(sumBy(shown, 'day'))}</td><td className="p-2 text-right">{fmt(sumBy(shown, 'night'))}</td>
            <td className="p-2 text-right">{fmt(sumBy(shown, 'shifts'))}</td><td className="p-2 text-right">{fmt(sumBy(shown, 'downtime'))}</td>
            <td colSpan={4} /><td className="p-2 text-right">{money(sumBy(shown, 'cost'))}</td><td /></tr></tfoot>}>
          {byDay(shown).flatMap(([date, list]) => [
            ...list.map(r => <tr key={r.key} className="border-t">
              <td className="p-2"><DateText iso={r.date} /></td><td className="p-2"><Link className="underline text-navy" to={`/fleet/machine/${r.equipment_id}`}>{r.equipment_id}</Link></td>
              <td className="p-2">{r.type}</td><td className="p-2">{r.contractor}</td>
              <td className="p-2 text-right">{r.day ? fmt(r.day) : ''}</td><td className="p-2 text-right">{r.night ? fmt(r.night) : ''}</td>
              <td className="p-2 text-right">{r.shifts ? fmt(r.shifts) : ''}</td><td className="p-2 text-right">{r.downtime ? fmt(r.downtime) : ''}</td>
              <td className="p-2 text-xs min-w-[10rem]">{r.work.join('; ') || '—'}</td>
              <td className="p-2 text-right">{rate(r, r.day_rate)}</td><td className="p-2 text-right">{rate(r, r.night_rate)}</td><td className="p-2 text-right">{rate(r, r.shift_rate)}</td>
              <td className="p-2 text-right font-semibold">{r.ownership === 'Owned' ? <span className="text-gray-600 font-normal" data-sort="0">Owned</span> : money(r.cost)}</td><td className="p-2 text-xs">{r.notes.join('; ') || ''}</td>
            </tr>),
            list.length > 1 && <tr key={`${date}-sub`} data-group="1" className="border-t bg-slate/60 text-xs font-semibold text-gray-700">
              <td className="p-2" colSpan={4}><span>Day total</span> · <DateText iso={date} /></td>
              <td className="p-2 text-right">{sumBy(list, 'day') ? fmt(sumBy(list, 'day')) : ''}</td><td className="p-2 text-right">{sumBy(list, 'night') ? fmt(sumBy(list, 'night')) : ''}</td>
              <td className="p-2 text-right">{sumBy(list, 'shifts') ? fmt(sumBy(list, 'shifts')) : ''}</td><td className="p-2 text-right">{sumBy(list, 'downtime') ? fmt(sumBy(list, 'downtime')) : ''}</td>
              <td colSpan={4} /><td className="p-2 text-right">{money(sumBy(list, 'cost'))}</td><td />
            </tr>,
          ].filter(Boolean))}
        </Table>)}
      <p className="text-xs text-gray-600">Cost for the day = day hours × day rate + night hours × night rate + shifts × shift rate. Owned machines show "Owned" and cost nothing here; their use and fuel are still recorded. Grey rows are the total for each day.</p>
    </div>
  )
}
