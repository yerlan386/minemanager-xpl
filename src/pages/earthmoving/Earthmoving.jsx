// Earthmoving: one record per section per shift - section name, hours worked,
// equipment used, stripping removed and gravel removed (Earl, 9 Dec 2026).
// Replaces the old truck-load stripping form under Shift -> Volumes.
import { useMemo, useState } from 'react'
import { NavLink, Routes, Route } from 'react-router-dom'
import { format, subDays } from 'date-fns'
import { Plus, Trash2 } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useRows } from '../../hooks/useRows'
import { opsInsert, opsDelete, m3 } from '../../lib/ops'
import { today } from '../../lib/validate'
import { SHIFT_TYPES } from '../../data/constants'
import { Input, Select, NumberInput } from '../../components/ui/FormField'
import { EmptyState } from '../../components/ui/EmptyState'
import { LoadingRecords, LoadError, SuccessBanner } from '../../components/ui/States'
import { NotFound } from '../system/SystemPages'
import { Blocks } from '../shift/Volumes'
import { ErrorBox, Table, fmt } from '../fleet/common'

const blank = () => ({ date: today(), shift: 'Day', section: '', block_id: '', equipment_ids: [], hours_worked: '', stripping_m3: '', gravel_m3: '', notes: '' })
const n0 = v => Number(v || 0)
const ratio = (strip, gravel) => (gravel > 0 ? (strip / gravel).toFixed(2) : '—')

/** Same rules as the server (earthmoving_guard and the table checks). */
export function validateEarthmoving(r) {
  const e = {}
  if (!r.date) e.date = 'Date is required.'; else if (r.date > today()) e.date = 'Date cannot be in the future.'
  if (!String(r.section).trim()) e.section = 'Section name is required.'
  if (r.hours_worked !== '' && (Number(r.hours_worked) < 0 || Number(r.hours_worked) > 24)) e.hours_worked = 'Hours worked must be 0 to 24.'
  for (const k of ['stripping_m3', 'gravel_m3']) if (r[k] !== '' && Number(r[k]) < 0) e[k] = 'Cannot be negative.'
  if (!e.hours_worked && !e.stripping_m3 && !e.gravel_m3 && !n0(r.hours_worked) && !n0(r.stripping_m3) && !n0(r.gravel_m3))
    e.hours_worked = 'Enter the hours worked, stripping removed or gravel removed.'
  return e
}

function useEarthmovingRole() {
  const { user } = useAuth()
  return { canWrite: ['Manager', 'Engineer'].includes(user?.role), isManager: user?.role === 'Manager' }
}

function Tabs() {
  const cls = ({ isActive }) => `px-3 py-1.5 text-sm font-semibold rounded-lg ${isActive ? 'bg-navy text-white' : 'bg-white text-gray-700 border'}`
  return (
    <div className="flex flex-wrap gap-2">
      <NavLink to="/earthmoving" end className={cls}>Daily log</NavLink>
      <NavLink to="/earthmoving/sections" className={cls}>By section</NavLink>
      <NavLink to="/earthmoving/blocks" className={cls}>Blocks</NavLink>
    </div>
  )
}

function Totals({ rows }) {
  const hours = rows.reduce((s, r) => s + n0(r.hours_worked), 0)
  const strip = rows.reduce((s, r) => s + n0(r.stripping_m3), 0)
  const gravel = rows.reduce((s, r) => s + n0(r.gravel_m3), 0)
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
      <div className="card"><p className="text-sm text-gray-600">Hours worked</p><p className="text-2xl font-bold text-navy">{fmt(hours)} h</p></div>
      <div className="card"><p className="text-sm text-gray-600">Stripping removed</p><p className="text-2xl font-bold text-navy">{m3(strip)}</p></div>
      <div className="card"><p className="text-sm text-gray-600">Gravel removed</p><p className="text-2xl font-bold text-navy">{m3(gravel)}</p></div>
      <div className="card"><p className="text-sm text-gray-600">Strip ratio (stripping ÷ gravel)</p><p className="text-2xl font-bold text-navy">{ratio(strip, gravel)}</p></div>
    </div>
  )
}

function DateFilter({ from, to, setFrom, setTo, children }) {
  return (
    <div className="card grid grid-cols-2 sm:grid-cols-4 gap-3 items-end">
      <div><label htmlFor="em-from" className="form-label">From</label><input id="em-from" type="date" className="form-input" value={from} max={to} onChange={e => setFrom(e.target.value)} /></div>
      <div><label htmlFor="em-to" className="form-label">To</label><input id="em-to" type="date" className="form-input" value={to} min={from} onChange={e => setTo(e.target.value)} /></div>
      {children}
    </div>
  )
}

function DailyLog() {
  const { canWrite, isManager } = useEarthmovingRole()
  const list = useRows('earthmoving_entries', { order: 'date' })
  const eq = useRows('equipment', { order: 'id', ascending: true })
  const blocks = useRows('mine_blocks', { order: 'name', ascending: true })
  const hourLog = useRows('equipment_daily_log', { order: 'date' })
  const [f, setF] = useState(null)
  const [errs, setErrs] = useState({}); const [err, setErr] = useState(''); const [ok, setOk] = useState('')
  const [from, setFrom] = useState(format(subDays(new Date(), 30), 'yyyy-MM-dd')); const [to, setTo] = useState(today()); const [sec, setSec] = useState('')
  const set = k => e => setF(p => ({ ...p, [k]: e.target.value }))

  const sections = useMemo(() => [...new Set([...(list.rows || []).map(r => r.section), ...(blocks.rows || []).map(b => b.name)])].sort(), [list.rows, blocks.rows])
  // hours the picked machines logged on the Yellow fleet hour log for this date and shift
  const fleetHours = useMemo(() => {
    if (!f || !f.equipment_ids.length) return null
    const l = (hourLog.rows || []).filter(x => x.date === f.date && x.shift === f.shift && f.equipment_ids.includes(x.equipment_id))
    return l.length ? l.reduce((s, x) => s + n0(x.hours_worked), 0) : null
  }, [f, hourLog.rows])

  function toggle(id) { setF(p => ({ ...p, equipment_ids: p.equipment_ids.includes(id) ? p.equipment_ids.filter(x => x !== id) : [...p.equipment_ids, id] })) }
  async function save() {
    const e = validateEarthmoving(f); setErrs(e); setErr(''); setOk('')
    if (Object.keys(e).length) return
    try {
      await opsInsert('earthmoving_entries', { date: f.date, shift: f.shift, section: f.section.trim(), block_id: f.block_id || null, equipment_ids: f.equipment_ids,
        hours_worked: n0(f.hours_worked), stripping_m3: n0(f.stripping_m3), gravel_m3: n0(f.gravel_m3), notes: f.notes.trim() || null })
      setOk('Earthmoving entry saved.'); setF(null); list.reload()
    } catch (x) { setErr(x.message) }
  }
  async function remove(r) {
    if (!window.confirm(`Delete the ${r.section} entry for ${r.date}?`)) return
    setErr(''); setOk('')
    try { await opsDelete('earthmoving_entries', { id: r.id }); setOk('Entry deleted.'); list.reload() } catch (x) { setErr(x.message) }
  }

  if (list.rows === null || eq.rows === null) return <LoadingRecords />
  const shown = list.rows.filter(r => r.date >= from && r.date <= to && (!sec || r.section === sec))
  const machines = eq.rows.filter(m => m.status !== 'Off site' && !/plant|scrubber|concentrator|table/i.test(`${m.type} ${m.description || ''}`))
  return (
    <div className="space-y-4">
      <SuccessBanner>{ok}</SuccessBanner>
      {list.err && <LoadError message={list.err} onRetry={list.reload} />}
      {canWrite && !f && <button onClick={() => { setF(blank()); setErrs({}) }} className="btn-primary gap-1.5"><Plus size={16} /> New earthmoving entry</button>}
      {f && (
        <div className="card space-y-3">
          <h3 className="font-bold text-navy">Earthmoving entry</h3>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Input label="Date" type="date" required max={today()} value={f.date} onChange={set('date')} error={errs.date} />
            <Select label="Shift" required options={SHIFT_TYPES} value={f.shift} onChange={set('shift')} />
            <Input label="Section name" required list="em-sections" value={f.section} onChange={set('section')} error={errs.section} placeholder="e.g. Pit 1 north" />
            <datalist id="em-sections">{sections.map(s => <option key={s} value={s} />)}</datalist>
            <Select label="Block (optional)" placeholder="No block" options={(blocks.rows || []).map(b => ({ value: b.id, label: b.name }))} value={f.block_id} onChange={set('block_id')}
              hint="Pick the block to count the stripping in its progress." />
            <NumberInput label="Hours worked" suffix="h" max="24" value={f.hours_worked} onChange={set('hours_worked')} error={errs.hours_worked}
              hint={fleetHours !== null ? `Hour log shows ${fmt(fleetHours)} h for these machines` : 'Machine hours spent on this section'} />
            <NumberInput label="Stripping removed" suffix="m³" value={f.stripping_m3} onChange={set('stripping_m3')} error={errs.stripping_m3} />
            <NumberInput label="Gravel removed" suffix="m³" value={f.gravel_m3} onChange={set('gravel_m3')} error={errs.gravel_m3} />
            <Input label="Notes" value={f.notes} onChange={set('notes')} />
          </div>
          <fieldset>
            <legend className="form-label">Equipment used</legend>
            {machines.length === 0 ? <p className="text-sm text-gray-600">No machines in the Yellow fleet register yet.</p> : (
              <div className="flex flex-wrap gap-2">
                {machines.map(m => { const on = f.equipment_ids.includes(m.id); return (
                  <button key={m.id} type="button" aria-pressed={on} onClick={() => toggle(m.id)}
                    className={`px-3 py-1.5 rounded-lg text-sm border ${on ? 'bg-navy text-white border-navy' : 'bg-white text-gray-700'}`}>
                    {m.id} · {m.description || m.type}</button>) })}
              </div>)}
          </fieldset>
          <div className="grid grid-cols-2 gap-3 bg-slate rounded-xl p-3 text-sm" aria-live="polite">
            <div><p className="text-gray-600">Strip ratio</p><p className="text-lg font-bold text-navy">{ratio(n0(f.stripping_m3), n0(f.gravel_m3))}</p></div>
            <div><p className="text-gray-600">Total moved</p><p className="text-lg font-bold text-navy">{m3(n0(f.stripping_m3) + n0(f.gravel_m3))}</p></div>
          </div>
          <ErrorBox>{err}</ErrorBox>
          <div className="flex gap-2"><button onClick={save} className="btn-primary flex-1">Save entry</button><button onClick={() => setF(null)} className="btn-outline">Cancel</button></div>
        </div>
      )}
      {!f && <ErrorBox>{err}</ErrorBox>}
      <DateFilter from={from} to={to} setFrom={setFrom} setTo={setTo}>
        <div><label htmlFor="em-sec" className="form-label">Section</label><select id="em-sec" className="form-select" value={sec} onChange={e => setSec(e.target.value)}>
          <option value="">All</option>{sections.map(s => <option key={s}>{s}</option>)}</select></div>
      </DateFilter>
      <Totals rows={shown} />
      {shown.length === 0 ? <EmptyState title={list.rows.length ? 'No entries in these dates' : 'No earthmoving entries yet'} description="Record each section worked per shift: hours, equipment, stripping and gravel removed." /> : (
        <Table exportName="earthmoving" head={['Date', 'Shift', 'Section', 'Equipment used', { l: 'Hours', r: 1 }, { l: 'Stripping m³', r: 1 }, { l: 'Gravel m³', r: 1 }, { l: 'Strip ratio', r: 1 }, 'Notes', '']}
          foot={<tfoot><tr className="border-t font-semibold bg-slate"><td className="p-2" colSpan={4}>Totals</td>
            <td className="p-2 text-right">{fmt(shown.reduce((s, r) => s + n0(r.hours_worked), 0))}</td>
            <td className="p-2 text-right">{fmt(shown.reduce((s, r) => s + n0(r.stripping_m3), 0))}</td>
            <td className="p-2 text-right">{fmt(shown.reduce((s, r) => s + n0(r.gravel_m3), 0))}</td>
            <td className="p-2 text-right">{ratio(shown.reduce((s, r) => s + n0(r.stripping_m3), 0), shown.reduce((s, r) => s + n0(r.gravel_m3), 0))}</td><td colSpan={2} /></tr></tfoot>}>
          {shown.map(r => <tr key={r.id} className="border-t">
            <td className="p-2 whitespace-nowrap">{r.date}</td><td className="p-2">{r.shift}</td><td className="p-2 font-semibold">{r.section}</td>
            <td className="p-2 text-xs">{r.equipment_ids?.length ? r.equipment_ids.join(', ') : '—'}</td>
            <td className="p-2 text-right">{fmt(r.hours_worked)}</td><td className="p-2 text-right">{fmt(r.stripping_m3)}</td><td className="p-2 text-right">{fmt(r.gravel_m3)}</td>
            <td className="p-2 text-right">{ratio(n0(r.stripping_m3), n0(r.gravel_m3))}</td><td className="p-2 text-xs">{r.notes || '—'}</td>
            <td className="p-2">{isManager && <button onClick={() => remove(r)} className="text-gray-500 hover:text-red-700" title="Delete entry" aria-label="Delete entry"><Trash2 size={15} /></button>}</td>
          </tr>)}
        </Table>)}
    </div>
  )
}

function BySection() {
  const list = useRows('earthmoving_entries', { order: 'date' })
  const [from, setFrom] = useState(format(new Date(), 'yyyy-MM-01')); const [to, setTo] = useState(today())
  const rows = useMemo(() => {
    const by = {}
    for (const r of (list.rows || []).filter(x => x.date >= from && x.date <= to)) {
      const s = (by[r.section] ||= { section: r.section, entries: 0, days: new Set(), hours: 0, strip: 0, gravel: 0, eq: new Set(), last: r.date })
      s.entries += 1; s.days.add(r.date); s.hours += n0(r.hours_worked); s.strip += n0(r.stripping_m3); s.gravel += n0(r.gravel_m3)
      for (const id of r.equipment_ids || []) s.eq.add(id)
      if (r.date > s.last) s.last = r.date
    }
    return Object.values(by).sort((a, b) => b.strip + b.gravel - (a.strip + a.gravel))
  }, [list.rows, from, to])
  if (list.rows === null) return <LoadingRecords />
  const all = (list.rows || []).filter(x => x.date >= from && x.date <= to)
  return (
    <div className="space-y-4">
      {list.err && <LoadError message={list.err} onRetry={list.reload} />}
      <DateFilter from={from} to={to} setFrom={setFrom} setTo={setTo} />
      <Totals rows={all} />
      {rows.length === 0 ? <EmptyState title="No earthmoving in these dates" /> : (
        <Table exportName="earthmoving-by-section" head={['Section', { l: 'Days', r: 1 }, { l: 'Hours', r: 1 }, { l: 'Stripping m³', r: 1 }, { l: 'Gravel m³', r: 1 }, { l: 'Strip ratio', r: 1 },
          { l: 'm³ per hour', r: 1 }, 'Equipment used', 'Last worked']}>
          {rows.map(s => <tr key={s.section} className="border-t">
            <td className="p-2 font-semibold">{s.section}</td><td className="p-2 text-right">{s.days.size}</td><td className="p-2 text-right">{fmt(s.hours)}</td>
            <td className="p-2 text-right">{fmt(s.strip)}</td><td className="p-2 text-right">{fmt(s.gravel)}</td><td className="p-2 text-right">{ratio(s.strip, s.gravel)}</td>
            <td className="p-2 text-right">{s.hours > 0 ? fmt((s.strip + s.gravel) / s.hours) : '—'}</td>
            <td className="p-2 text-xs">{[...s.eq].sort().join(', ') || '—'}</td><td className="p-2">{s.last}</td></tr>)}
        </Table>)}
      <p className="text-xs text-gray-600">Strip ratio = stripping removed ÷ gravel removed. m³ per hour = (stripping + gravel) ÷ hours worked.</p>
    </div>
  )
}

export default function Earthmoving() {
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold text-navy">Earthmoving</h1>
      <Tabs />
      <Routes>
        <Route index element={<DailyLog />} />
        <Route path="sections" element={<BySection />} />
        <Route path="blocks" element={<Blocks />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </div>
  )
}
