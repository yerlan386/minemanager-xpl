// Earthmoving: one record per section per shift - section name, hours worked,
// equipment used, stripping removed and gravel removed (Earl, 9 Dec 2026).
// Replaces the old truck-load stripping form under Shift -> Volumes.
import { useEffect, useMemo, useState } from 'react'
import { Routes, Route, useSearchParams } from 'react-router-dom'
import { TabBar, TabLink } from '../../components/ui/Tabs'
import { format, addDays, parseISO } from 'date-fns'
import { Plus, Trash2, ChevronDown, ChevronUp } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useRows } from '../../hooks/useRows'
import { opsInsert, opsUpdate, opsDelete, m3 } from '../../lib/ops'
import { today } from '../../lib/validate'
import { SHIFT_TYPES } from '../../data/constants'
import { Input, Select, NumberInput } from '../../components/ui/FormField'
import { EmptyState } from '../../components/ui/EmptyState'
import { LoadingRecords, LoadError, SuccessBanner } from '../../components/ui/States'
import { NotFound } from '../system/SystemPages'
import { Blocks } from '../shift/Volumes'
import { ErrorBox, Table, Parts, fmt } from '../fleet/common'
import { EarthmovingKpis } from './EarthmovingKpis'
import { PeriodFilter } from '../../components/ui/PeriodFilter'
import { DateText } from '../../components/ui/DateText'
import { useConfirm } from '../../components/ui/Modal'
import { FormActions } from '../../components/ui/FormActions'
import { defaultFrom, showDate } from '../../lib/dates'

const blank = (keep = {}) => ({ date: today(), shift: 'Day', section: '', block_id: '', equipment_ids: [], hours_worked: '', stripping_m3: '', gravel_m3: '', notes: '', ...keep })
const NEW_BLOCK = '__new__'
const n0 = v => Number(v || 0)
const ratio = (strip, gravel) => (gravel > 0 ? (strip / gravel).toFixed(2) : '—')

/** Same rules as the server (earthmoving_guard and the table checks). */
export function validateEarthmoving(r) {
  const e = {}
  if (!r.date) e.date = 'Date is required.'; else if (r.date > today()) e.date = 'Date cannot be in the future.'
  if (!String(r.section).trim() && !r.block_id) e.block_id = 'Pick a block (or type an area name under More details).'
  if (r.hours_worked !== '' && (Number(r.hours_worked) < 0 || Number(r.hours_worked) > 24)) e.hours_worked = 'Hours worked must be 0 to 24.'
  for (const k of ['stripping_m3', 'gravel_m3']) if (r[k] !== '' && Number(r[k]) < 0) e[k] = 'Cannot be negative.'
  if (!e.hours_worked && !e.stripping_m3 && !e.gravel_m3 && !n0(r.hours_worked) && !n0(r.stripping_m3) && !n0(r.gravel_m3))
    e.stripping_m3 = 'Enter topsoil, gravel or hours worked.'
  return e
}

function useEarthmovingRole() {
  const { user } = useAuth()
  return { canWrite: ['Manager', 'Engineer'].includes(user?.role), isManager: user?.role === 'Manager' }
}

function Tabs() {
  return (
    <TabBar label="Earthmoving sections">
      <TabLink to="/earthmoving" end>Daily log</TabLink>
      <TabLink to="/earthmoving/sections">By block</TabLink>
      <TabLink to="/earthmoving/blocks">Blocks</TabLink>
    </TabBar>
  )
}

function Totals({ rows }) {
  const hours = rows.reduce((s, r) => s + n0(r.hours_worked), 0)
  const strip = rows.reduce((s, r) => s + n0(r.stripping_m3), 0)
  const gravel = rows.reduce((s, r) => s + n0(r.gravel_m3), 0)
  return (
    <section aria-label="Totals for these dates" className="space-y-2">
      <h3 className="text-xs font-semibold text-gray-600 uppercase tracking-wide">Totals for these dates</h3>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="card"><p className="text-sm text-gray-600">Hours worked</p><p className="text-2xl font-bold text-navy">{fmt(hours)} h</p></div>
        <div className="card"><p className="text-sm text-gray-600">Topsoil removed</p><p className="text-2xl font-bold text-navy">{m3(strip)}</p></div>
        <div className="card"><p className="text-sm text-gray-600">Gravel removed</p><p className="text-2xl font-bold text-navy">{m3(gravel)}</p></div>
        <div className="card"><p className="text-sm text-gray-600">Strip ratio · these dates</p><p className="text-2xl font-bold text-navy">{ratio(strip, gravel)}</p></div>
      </div>
    </section>
  )
}

function DateFilter({ id = 'em', from, to, setFrom, setTo, children }) {
  return <PeriodFilter id={id} from={from} to={to} setFrom={setFrom} setTo={setTo}>{children}</PeriodFilter>
}

function DailyLog() {
  const { canWrite, isManager } = useEarthmovingRole()
  const list = useRows('earthmoving_entries', { order: 'date' })
  const eq = useRows('equipment', { order: 'id', ascending: true })
  const blocks = useRows('mine_blocks', { order: 'name', ascending: true })
  const hourLog = useRows('equipment_daily_log', { order: 'date' })
  const [f, setF] = useState(null)
  const [more, setMore] = useState(false)
  const [newBlock, setNewBlock] = useState('')
  const [errs, setErrs] = useState({}); const [err, setErr] = useState(''); const [ok, setOk] = useState('')
  const [from, setFrom] = useState(defaultFrom()); const [to, setTo] = useState(today()); const [sec, setSec] = useState('')
  const set = k => e => setF(p => ({ ...p, [k]: e.target.value }))
  const [ask, confirmBox] = useConfirm()
  // "Log earthmoving" on the Dashboard opens the form straight away (?new=1)
  const [params, setParams] = useSearchParams()
  useEffect(() => {
    if (params.get('new') && canWrite) { setF(blank()); setErrs({}); setMore(false); setParams({}, { replace: true }) }
  }, [params, canWrite, setParams])

  const sections = useMemo(() => [...new Set([...(list.rows || []).map(r => r.section), ...(blocks.rows || []).map(b => b.name)])].sort(), [list.rows, blocks.rows])
  // hours the picked machines logged on the Yellow fleet hour log for this date and shift
  const fleetHours = useMemo(() => {
    if (!f || !f.equipment_ids.length) return null
    const l = (hourLog.rows || []).filter(x => x.date === f.date && x.shift === f.shift && f.equipment_ids.includes(x.equipment_id))
    return l.length ? l.reduce((s, x) => s + n0(x.hours_worked), 0) : null
  }, [f, hourLog.rows])

  function toggle(id) { setF(p => ({ ...p, equipment_ids: p.equipment_ids.includes(id) ? p.equipment_ids.filter(x => x !== id) : [...p.equipment_ids, id] })) }
  async function addBlock() {
    const name = newBlock.trim(); setErr('')
    if (!name) { setErrs(p => ({ ...p, block_id: 'Type the new block name.' })); return }
    const dup = (blocks.rows || []).find(b => b.name.toLowerCase() === name.toLowerCase())
    if (dup) { setF(p => ({ ...p, block_id: dup.id })); setNewBlock(''); return }
    try {
      const b = await opsInsert('mine_blocks', { name })
      await blocks.reload(); setF(p => ({ ...p, block_id: b.id })); setNewBlock(''); setErrs(p => ({ ...p, block_id: undefined })); setOk(`Block ${name} added.`)
    } catch (x) { setErr(x.message) }
  }
  async function save(next) {
    const e = validateEarthmoving(f); setErrs(e); setErr(''); setOk('')
    if (Object.keys(e).length) return
    const blockName = (blocks.rows || []).find(b => b.id === f.block_id)?.name || ''
    try {
      await opsInsert('earthmoving_entries', { date: f.date, shift: f.shift, section: f.section.trim() || blockName, block_id: f.block_id || null, equipment_ids: f.equipment_ids,
        hours_worked: n0(f.hours_worked), stripping_m3: n0(f.stripping_m3), gravel_m3: n0(f.gravel_m3), notes: f.notes.trim() || null })
      setOk('Earthmoving entry saved.'); list.reload()
      if (next) {
        // keep the block, machines and shift; move to the next day (not past today)
        const d = format(addDays(parseISO(f.date), 1), 'yyyy-MM-dd')
        setF(blank({ date: d > today() ? today() : d, shift: f.shift, section: f.section, block_id: f.block_id, equipment_ids: f.equipment_ids }))
      } else setF(null)
    } catch (x) { setErr(x.message) }
  }
  async function remove(r) {
    const yes = await ask({ title: 'Delete this earthmoving entry?', rows: [['Date', showDate(r.date)], ['Shift', r.shift], ['Block / area', r.section],
      ['Topsoil', m3(r.stripping_m3)], ['Gravel', m3(r.gravel_m3)], ['Hours', r.hours_worked ? `${fmt(r.hours_worked)} h` : null], ['Notes', r.notes]] })
    if (!yes) return
    setErr(''); setOk('')
    try { await opsDelete('earthmoving_entries', { id: r.id }); setOk('Entry deleted.'); list.reload() } catch (x) { setErr(x.message) }
  }

  if (list.rows === null || eq.rows === null) return <LoadingRecords />
  const shown = list.rows.filter(r => r.date >= from && r.date <= to && (!sec || r.section === sec))
  const machines = eq.rows.filter(m => m.status !== 'Off site' && !/plant|scrubber|concentrator|table/i.test(`${m.type} ${m.description || ''}`))
  return (
    <div className="space-y-4">
      {confirmBox}
      <SuccessBanner>{ok}</SuccessBanner>
      {list.err && <LoadError message={list.err} onRetry={list.reload} />}
      {canWrite && !f && <button onClick={() => { setF(blank()); setErrs({}); setMore(false) }} className="btn-primary gap-1.5 w-full sm:w-auto"><Plus size={18} /> New earthmoving entry</button>}
      {f && (
        <div className="card space-y-3">
          <h3 className="font-bold text-navy">Earthmoving entry</h3>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Input label="Date" type="date" required max={today()} value={f.date} onChange={set('date')} error={errs.date} />
            <Select label="Block" required placeholder="Pick a block" value={f.block_id} onChange={set('block_id')} error={f.block_id === NEW_BLOCK ? undefined : errs.block_id}
              options={[...(blocks.rows || []).filter(b => b.active !== false || b.id === f.block_id).map(b => ({ value: b.id, label: b.name })), { value: NEW_BLOCK, label: '+ Add new block…' }]} />
            <NumberInput label="Topsoil removed" suffix="m³" value={f.stripping_m3} onChange={set('stripping_m3')} error={errs.stripping_m3} />
            <NumberInput label="Gravel removed" suffix="m³" value={f.gravel_m3} onChange={set('gravel_m3')} error={errs.gravel_m3} />
          </div>
          {f.block_id === NEW_BLOCK && (
            <div className="flex flex-wrap gap-2 items-end bg-slate rounded-xl p-3">
              <div className="flex-1 min-w-[12rem]"><Input label="New block name" value={newBlock} onChange={e => setNewBlock(e.target.value)} error={errs.block_id}
                placeholder="e.g. Water block 2" onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addBlock() } }} autoFocus /></div>
              <button type="button" onClick={addBlock} className="btn-primary">Add block</button>
            </div>)}
          <button type="button" onClick={() => setMore(m => !m)} className="text-sm font-semibold text-navy flex items-center gap-1" aria-expanded={more}>
            {more ? <ChevronUp size={16} /> : <ChevronDown size={16} />} More details (shift, hours, machines, notes)</button>
          {more && <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <Select label="Shift" required options={SHIFT_TYPES} value={f.shift} onChange={set('shift')} />
              <Input label="Area within block (optional)" list="em-sections" value={f.section} onChange={set('section')} error={errs.section} placeholder="e.g. Pit 1 north"
                hint="Leave blank to use the block name." />
              <datalist id="em-sections">{sections.map(s => <option key={s} value={s} />)}</datalist>
              <NumberInput label="Hours worked" suffix="h" max="24" value={f.hours_worked} onChange={set('hours_worked')} error={errs.hours_worked}
                hint={fleetHours !== null ? `Hour log shows ${fmt(fleetHours)} h for these machines` : 'Machine hours spent on this section'} />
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
          </>}
          <div className="grid grid-cols-2 gap-3 bg-slate rounded-xl p-3 text-sm" aria-live="polite">
            <div><p className="text-gray-600">Strip ratio</p><p className="text-lg font-bold text-navy">{ratio(n0(f.stripping_m3), n0(f.gravel_m3))}</p></div>
            <div><p className="text-gray-600">Total moved</p><p className="text-lg font-bold text-navy">{m3(n0(f.stripping_m3) + n0(f.gravel_m3))}</p></div>
          </div>
          <ErrorBox>{err}</ErrorBox>
          <FormActions onSave={() => save(false)} onSaveNext={() => save(true)} nextLabel="Save and next day" nextTitle="Save, then start the next day for the same block"
            disabled={f.block_id === NEW_BLOCK} onCancel={() => setF(null)} />
        </div>
      )}
      {!f && (list.rows.length ? <EarthmovingKpis rows={list.rows} />
        : <EmptyState title="No earthmoving logged yet" description="Log the first entry: pick the block and type the topsoil and gravel moved. The figures and charts appear here once there are entries." />)}
      {!f && <ErrorBox>{err}</ErrorBox>}
      <DateFilter from={from} to={to} setFrom={setFrom} setTo={setTo}>
        <div><label htmlFor="em-sec" className="form-label">Block / area</label><select id="em-sec" className="form-select" value={sec} onChange={e => setSec(e.target.value)}>
          <option value="">All</option>{sections.map(s => <option key={s}>{s}</option>)}</select></div>
      </DateFilter>
      {list.rows.length > 0 && shown.length > 0 && <Totals rows={shown} />}
      {list.rows.length > 0 && shown.length === 0 && <EmptyState title="No entries in these dates" description="Pick other dates above, or log a new entry." />}
      {shown.length > 0 && (
        <Table exportName="earthmoving" head={['Date', 'Shift', 'Block / area', 'Equipment used', { l: 'Hours', r: 1 }, { l: 'Topsoil m³', r: 1 }, { l: 'Gravel m³', r: 1 }, 'Notes', '']}
          cards={r => ({ title: <DateText iso={r.date} />, sub: <Parts items={[r.section, r.shift]} />, value: m3(n0(r.stripping_m3) + n0(r.gravel_m3)),
            lines: [['Topsoil', m3(r.stripping_m3)], ['Gravel', m3(r.gravel_m3)], ['Hours', r.hours_worked ? `${fmt(r.hours_worked)} h` : '—'], ['Machines', r.equipment_ids?.join(', ') || '—'], ['Notes', r.notes]],
            action: isManager && <button onClick={() => remove(r)} className="w-11 h-11 inline-flex items-center justify-center text-gray-600 hover:text-red-700" title="Delete entry" aria-label="Delete entry"><Trash2 size={16} /></button> })}
          rows={shown}
          foot={<tfoot><tr className="border-t font-semibold bg-slate"><td className="p-2" colSpan={4}>Totals</td>
            <td className="p-2 text-right">{fmt(shown.reduce((s, r) => s + n0(r.hours_worked), 0))}</td>
            <td className="p-2 text-right">{fmt(shown.reduce((s, r) => s + n0(r.stripping_m3), 0))}</td>
            <td className="p-2 text-right">{fmt(shown.reduce((s, r) => s + n0(r.gravel_m3), 0))}</td>
            <td colSpan={2} /></tr></tfoot>}>
          {shown.map(r => <tr key={r.id} className="border-t">
            <td className="p-2"><DateText iso={r.date} /></td><td className="p-2">{r.shift}</td><td className="p-2 font-semibold">{r.section}</td>
            <td className="p-2 text-xs">{r.equipment_ids?.length ? r.equipment_ids.join(', ') : '—'}</td>
            <td className="p-2 text-right">{fmt(r.hours_worked)}</td><td className="p-2 text-right">{fmt(r.stripping_m3)}</td><td className="p-2 text-right">{fmt(r.gravel_m3)}</td>
            <td className="p-2 text-xs">{r.notes || '—'}</td>
            <td className="p-2">{isManager && <button onClick={() => remove(r)} className="text-gray-600 hover:text-red-700" title="Delete entry" aria-label="Delete entry"><Trash2 size={15} /></button>}</td>
          </tr>)}
        </Table>)}
    </div>
  )
}

function BySection() {
  const list = useRows('earthmoving_entries', { order: 'date' })
  const [from, setFrom] = useState(defaultFrom()); const [to, setTo] = useState(today())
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
      <DateFilter id="ems" from={from} to={to} setFrom={setFrom} setTo={setTo} />
      <Totals rows={all} />
      {rows.length === 0 ? <EmptyState title="No earthmoving in these dates" /> : (
        <Table exportName="earthmoving-by-section" head={['Block / area', { l: 'Days', r: 1 }, { l: 'Hours', r: 1 }, { l: 'Topsoil m³', r: 1 }, { l: 'Gravel m³', r: 1 }, { l: 'Strip ratio', r: 1 },
          { l: 'm³ per hour', r: 1 }, 'Equipment used', 'Last worked']}>
          {rows.map(s => <tr key={s.section} className="border-t">
            <td className="p-2 font-semibold">{s.section}</td><td className="p-2 text-right">{s.days.size}</td><td className="p-2 text-right">{fmt(s.hours)}</td>
            <td className="p-2 text-right">{fmt(s.strip)}</td><td className="p-2 text-right">{fmt(s.gravel)}</td><td className="p-2 text-right">{ratio(s.strip, s.gravel)}</td>
            <td className="p-2 text-right">{s.hours > 0 ? fmt((s.strip + s.gravel) / s.hours) : '—'}</td>
            <td className="p-2 text-xs">{[...s.eq].sort().join(', ') || '—'}</td><td className="p-2"><DateText iso={s.last} /></td></tr>)}
        </Table>)}
      <p className="text-xs text-gray-600">Strip ratio = topsoil removed ÷ gravel removed. m³ per hour = (topsoil + gravel) ÷ hours worked.</p>
    </div>
  )
}

/** Blocks tab: add a block here (Manager/Engineer), then the progress cards. */
function EarthBlocks() {
  const { canWrite } = useEarthmovingRole()
  const blocks = useRows('mine_blocks', { order: 'name', ascending: true })
  const [nb, setNb] = useState({ name: '', plan: '' }); const [err, setErr] = useState(''); const [ok, setOk] = useState(''); const [v, setV] = useState(0)
  async function add(e) {
    e.preventDefault(); setErr(''); setOk('')
    const name = nb.name.trim()
    if (!name) { setErr('Block name is required.'); return }
    if ((blocks.rows || []).some(b => b.name.toLowerCase() === name.toLowerCase())) { setErr('A block with this name already exists.'); return }
    if (nb.plan !== '' && Number(nb.plan) < 0) { setErr('Planned overburden must be zero or more.'); return }
    try {
      await opsInsert('mine_blocks', { name, planned_overburden_m3: nb.plan === '' ? null : Number(nb.plan) })
      setNb({ name: '', plan: '' }); setOk(`Block ${name} added.`); blocks.reload(); setV(x => x + 1)
    } catch (x) { setErr(x.message) }
  }
  async function rename(b) {
    const name = window.prompt('New name for this block', b.name)?.trim()
    if (!name || name === b.name) return
    setErr(''); setOk('')
    try { await opsUpdate('mine_blocks', { id: b.id }, { name }); setOk('Block renamed.'); blocks.reload(); setV(x => x + 1) } catch (x) { setErr(x.message) }
  }
  return (
    <div className="space-y-3">
      {canWrite && (
        <form onSubmit={add} className="card space-y-2">
          <h3 className="font-bold text-navy">Add a block</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-end">
            <Input label="Block name" required value={nb.name} onChange={e => setNb(p => ({ ...p, name: e.target.value }))} placeholder="e.g. Water block 2" />
            <NumberInput label="Planned overburden (optional)" suffix="m³" min="0" value={nb.plan} onChange={e => setNb(p => ({ ...p, plan: e.target.value }))} />
            <button className="btn-primary gap-1.5"><Plus size={16} /> Add block</button>
          </div>
          {(blocks.rows || []).length > 0 && <div className="flex flex-wrap gap-2 pt-1">
            {blocks.rows.map(b => <button type="button" key={b.id} onClick={() => rename(b)} className="px-2 py-1 rounded-lg border text-xs text-gray-700 hover:border-navy" title="Rename block">{b.name} ✎</button>)}
          </div>}
          <ErrorBox>{err}</ErrorBox><SuccessBanner>{ok}</SuccessBanner>
        </form>)}
      <Blocks key={v} />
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
        <Route path="blocks" element={<EarthBlocks />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </div>
  )
}
