// Washing: how long the wash plant ran and how much gravel was washed (Earl, 12 Dec 2026).
// Saves to washing_entries (no truck, m³ typed directly), so the Dashboard, daily report,
// clean-up due and cost per m³ count these figures too.
import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { FormActions } from '../../components/ui/FormActions'
import { Plus, Trash2 } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useRows } from '../../hooks/useRows'
import { opsInsert, opsDelete, m3, plantHours } from '../../lib/ops'
import { today } from '../../lib/validate'
import { SHIFT_TYPES } from '../../data/constants'
import { Input, Select, NumberInput } from '../../components/ui/FormField'
import { EmptyState } from '../../components/ui/EmptyState'
import { LoadingRecords, LoadError, SuccessBanner } from '../../components/ui/States'
import { ErrorBox, Table, fmt } from '../fleet/common'
import { PeriodFilter } from '../../components/ui/PeriodFilter'
import { DateText } from '../../components/ui/DateText'
import { useConfirm } from '../../components/ui/Modal'
import { defaultFrom, showDate } from '../../lib/dates'

const blank = () => ({ date: today(), shift: 'Day', plant_start: '', plant_stop: '', plant_hours: '', washed_m3: '', block_id: '', notes: '' })
const n0 = v => Number(v || 0)
const hhmm = t => (t ? String(t).slice(0, 5) : '—')
const rate = (m, h) => (h > 0 ? `${fmt(m / h)} m³/h` : '—')

/** Same rules as the server (volume_entry_calc for entries without a truck). */
export function validateWashing(r, dayHoursSoFar = 0) {
  const e = {}
  if (!r.date) e.date = 'Date is required.'; else if (r.date > today()) e.date = 'Date cannot be in the future.'
  if ((r.plant_start && !r.plant_stop) || (!r.plant_start && r.plant_stop)) e.plant_stop = 'Enter both start and stop times, or neither.'
  const h = r.plant_start && r.plant_stop ? plantHours(r.plant_start, r.plant_stop) : (r.plant_hours === '' ? null : Number(r.plant_hours))
  if (h !== null && (Number.isNaN(h) || h < 0 || h > 24)) e.plant_hours = 'Plant run hours must be 0 to 24.'
  else if (h !== null && dayHoursSoFar + h > 24) e.plant_hours = 'Plant run hours cannot be more than 24 in one day.'
  if (r.washed_m3 === '') e.washed_m3 = 'Enter the gravel washed (m³). Use 0 if none.'
  else if (Number(r.washed_m3) < 0) e.washed_m3 = 'Gravel washed cannot be negative.'
  if (!e.washed_m3 && !e.plant_hours && h === null && Number(r.washed_m3) === 0) e.plant_hours = 'Enter the plant run time or the gravel washed.'
  return e
}

export default function Washing() {
  const { user } = useAuth()
  const canWrite = ['Manager', 'Engineer'].includes(user?.role)
  const isManager = user?.role === 'Manager'
  const list = useRows('washing_entries', { order: 'date' })
  const blocks = useRows('mine_blocks', { order: 'name', ascending: true })
  const [f, setF] = useState(null)
  const [errs, setErrs] = useState({}); const [err, setErr] = useState(''); const [ok, setOk] = useState('')
  const [from, setFrom] = useState(defaultFrom()); const [to, setTo] = useState(today())
  const set = k => e => setF(p => ({ ...p, [k]: e.target.value }))
  const [ask, confirmBox] = useConfirm()
  // "Log washing" on the Dashboard opens the form straight away (?new=1)
  const [params, setParams] = useSearchParams()
  useEffect(() => {
    if (params.get('new') && canWrite) { setF(blank()); setErrs({}); setParams({}, { replace: true }) }
  }, [params, canWrite, setParams])

  const timed = f && f.plant_start && f.plant_stop ? plantHours(f.plant_start, f.plant_stop) : null
  const hours = f ? (timed ?? (f.plant_hours === '' ? null : Number(f.plant_hours))) : null
  const dayHours = useMemo(() => (f ? (list.rows || []).filter(r => r.date === f.date).reduce((s, r) => s + n0(r.plant_hours), 0) : 0), [f, list.rows])

  async function save() {
    const e = validateWashing(f, dayHours); setErrs(e); setErr(''); setOk('')
    if (Object.keys(e).length) return
    try {
      await opsInsert('washing_entries', {
        date: f.date, shift: f.shift, block_id: f.block_id || null,
        plant_start: f.plant_start || null, plant_stop: f.plant_stop || null,
        plant_hours: hours, washed_m3: Number(f.washed_m3), notes: f.notes.trim() || null,
      })
      setOk('Washing entry saved.'); setF(null); list.reload()
    } catch (x) { setErr(x.message) }
  }
  async function remove(r) {
    const yes = await ask({ title: 'Delete this washing entry?', rows: [['Date', showDate(r.date)], ['Shift', r.shift], ['Run hours', r.plant_hours == null ? '—' : `${fmt(r.plant_hours)} h`],
      ['Gravel washed', m3(r.washed_m3)], ['Block', (blocks.rows || []).find(b => b.id === r.block_id)?.name], ['Notes', r.notes]] })
    if (!yes) return
    setErr(''); setOk('')
    try { await opsDelete('washing_entries', { id: r.id }); setOk('Entry deleted.'); list.reload() } catch (x) { setErr(x.message) }
  }

  if (list.rows === null) return <LoadingRecords />
  const blockName = id => (blocks.rows || []).find(b => b.id === id)?.name || '—'
  const shown = list.rows.filter(r => r.date >= from && r.date <= to)
  const totH = shown.reduce((s, r) => s + n0(r.plant_hours), 0)
  const totM = shown.reduce((s, r) => s + n0(r.washed_m3), 0)
  const days = new Set(shown.filter(r => n0(r.plant_hours) > 0 || n0(r.washed_m3) > 0).map(r => r.date)).size

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold text-navy">Washing</h1>
      {confirmBox}
      <SuccessBanner>{ok}</SuccessBanner>
      {list.err && <LoadError message={list.err} onRetry={list.reload} />}
      {canWrite && !f && <button onClick={() => { setF(blank()); setErrs({}) }} className="btn-primary gap-1.5 w-full sm:w-auto"><Plus size={18} /> New washing entry</button>}
      {f && (
        <div className="card space-y-3">
          <h3 className="font-bold text-navy">Washing entry</h3>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Input label="Date" type="date" required max={today()} value={f.date} onChange={set('date')} error={errs.date} />
            <Select label="Shift" required options={SHIFT_TYPES} value={f.shift} onChange={set('shift')} />
            <Input label="Plant start" type="time" value={f.plant_start} onChange={set('plant_start')} />
            <Input label="Plant stop" type="time" value={f.plant_stop} onChange={set('plant_stop')} error={errs.plant_stop} />
            <NumberInput label="Plant run hours" suffix="h" max="24" step="0.25" value={timed !== null ? String(timed) : f.plant_hours} disabled={timed !== null}
              onChange={set('plant_hours')} error={errs.plant_hours}
              hint={timed !== null ? 'Worked out from start and stop' : 'Or type the hours if you have no times'} />
            <NumberInput label="Gravel washed" suffix="m³" required value={f.washed_m3} onChange={set('washed_m3')} error={errs.washed_m3} />
            <Select label="Block (optional)" placeholder="No block" options={(blocks.rows || []).map(b => ({ value: b.id, label: b.name }))} value={f.block_id} onChange={set('block_id')} />
            <Input label="Notes" value={f.notes} onChange={set('notes')} placeholder="e.g. stopped 1 h for screen repair" />
          </div>
          <div className="grid grid-cols-2 gap-3 bg-slate rounded-xl p-3 text-sm" aria-live="polite">
            <div><p className="text-gray-600">Washing rate</p><p className="text-lg font-bold text-navy">{rate(n0(f.washed_m3), n0(hours))}</p></div>
            <div><p className="text-gray-600">Plant hours already logged this day</p><p className="text-lg font-bold text-navy">{fmt(dayHours)} h</p></div>
          </div>
          <ErrorBox>{err}</ErrorBox>
          <FormActions onSave={save} onCancel={() => setF(null)} />
        </div>
      )}
      {!f && <ErrorBox>{err}</ErrorBox>}
      {list.rows.length === 0 && !f ? <EmptyState title="No washing logged yet" description="Log the first entry: how long the plant ran and how much gravel was washed. Totals and the list appear here once there are entries." /> : <>
      <PeriodFilter id="wl" from={from} to={to} setFrom={setFrom} setTo={setTo} />
      <h3 className="text-xs font-semibold text-gray-600 uppercase tracking-wide">Totals for these dates</h3>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="card"><p className="text-sm text-gray-600">Plant run hours</p><p className="text-2xl font-bold text-navy">{fmt(totH)} h</p></div>
        <div className="card"><p className="text-sm text-gray-600">Gravel washed</p><p className="text-2xl font-bold text-navy">{m3(totM)}</p></div>
        <div className="card"><p className="text-sm text-gray-600">Washing rate</p><p className="text-2xl font-bold text-navy">{rate(totM, totH)}</p></div>
        <div className="card"><p className="text-sm text-gray-600">Days the plant ran</p><p className="text-2xl font-bold text-navy">{days}</p></div>
      </div>
      {shown.length === 0 ? <EmptyState title="No entries in these dates" description="Pick other dates above, or log a new entry." /> : (
        <Table rows={shown} cards={r => ({ title: <DateText iso={r.date} />, sub: [r.shift, blockName(r.block_id) !== '—' ? blockName(r.block_id) : null].filter(Boolean).join(' · '), value: m3(r.washed_m3),
            lines: [['Run hours', r.plant_hours == null ? '—' : `${fmt(r.plant_hours)} h`], ['m³ per hour', rate(n0(r.washed_m3), n0(r.plant_hours))], ['Start – stop', r.plant_start ? `${hhmm(r.plant_start)} – ${hhmm(r.plant_stop)}` : null], ['Notes', r.notes || r.stockpile_comment]],
            action: isManager && <button onClick={() => remove(r)} className="w-11 h-11 inline-flex items-center justify-center text-gray-600 hover:text-red-700" title="Delete entry" aria-label="Delete entry"><Trash2 size={16} /></button> })}
          exportName="washing" head={['Date', 'Shift', 'Start', 'Stop', { l: 'Run hours', r: 1 }, { l: 'Gravel washed m³', r: 1 }, { l: 'm³ per hour', r: 1 }, 'Block', 'Notes', '']}
          foot={<tfoot><tr className="border-t font-semibold bg-slate"><td className="p-2" colSpan={4}>Totals</td>
            <td className="p-2 text-right">{fmt(totH)}</td><td className="p-2 text-right">{fmt(totM)}</td><td className="p-2 text-right">{rate(totM, totH)}</td><td colSpan={3} /></tr></tfoot>}>
          {shown.map(r => <tr key={r.id} className="border-t">
            <td className="p-2"><DateText iso={r.date} /></td><td className="p-2">{r.shift}</td>
            <td className="p-2">{hhmm(r.plant_start)}</td><td className="p-2">{hhmm(r.plant_stop)}</td>
            <td className="p-2 text-right">{r.plant_hours == null ? '—' : fmt(r.plant_hours)}</td><td className="p-2 text-right font-semibold">{fmt(r.washed_m3)}</td>
            <td className="p-2 text-right">{rate(n0(r.washed_m3), n0(r.plant_hours))}</td>
            <td className="p-2">{blockName(r.block_id)}</td><td className="p-2 text-xs">{r.notes || r.stockpile_comment || '—'}</td>
            <td className="p-2">{isManager && <button onClick={() => remove(r)} className="text-gray-600 hover:text-red-700" title="Delete entry" aria-label="Delete entry"><Trash2 size={15} /></button>}</td>
          </tr>)}
        </Table>)}
      </>}
    </div>
  )
}
