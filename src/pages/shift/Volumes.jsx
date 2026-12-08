// Stripping, mining and washing, water and power (build guide step 4/5).
// Volumes are always loads x the truck's load size, set by the Engineer.
// No actual gold weight here: expected gold shows only to Manager, Finance and Goldroom.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { NavLink, Routes, Route, Navigate } from 'react-router-dom'
import { AlertTriangle, Plus } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { can, seesGold } from '../../lib/roles'
import { opsSelect, opsInsert, opsUpdate, opsRpc, m3, plantHours } from '../../lib/ops'
import { today } from '../../lib/validate'
import { SHIFT_TYPES } from '../../data/constants'
import { Input, Select, NumberInput } from '../../components/ui/FormField'
import { PhotoField } from '../../components/ui/PhotoField'
import { Badge } from '../../components/ui/Badge'
import { EmptyState } from '../../components/ui/EmptyState'
import { LoadingRecords, LoadError, SuccessBanner } from '../../components/ui/States'

function useRows(table, opts) {
  const [rows, setRows] = useState(null)
  const [err, setErr] = useState('')
  const key = JSON.stringify(opts || {})
  const load = useCallback(async () => {
    setErr('')
    try { setRows(await opsSelect(table, opts)) } catch (e) { setErr(e.message); setRows([]) }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [table, key])
  useEffect(() => { load() }, [load])
  return { rows, err, reload: load }
}

function useSetting() {
  const s = useRows('site_settings', { order: 'key', ascending: true })
  const get = k => { const r = (s.rows || []).find(x => x.key === k); return r?.value ?? null }
  return { ...s, get }
}

const isTruck = e => /truck|tipper|dump|adt/i.test(`${e.type} ${e.description || ''}`)
const isGenerator = e => /gen/i.test(`${e.type} ${e.description || ''}`)
const eqLabel = e => `${e.id} · ${e.type}${e.load_size_m3 ? ` (${e.load_size_m3} m³/load)` : ''}`

function ErrorBox({ children }) {
  if (!children) return null
  return <div role="alert" className="rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 flex gap-2"><AlertTriangle size={16} className="shrink-0 mt-0.5" />{children}</div>
}

function SubTabs() {
  const cls = ({ isActive }) => `px-3 py-1.5 text-sm font-semibold rounded-lg ${isActive ? 'bg-navy text-white' : 'bg-white text-gray-700 border'}`
  return (
    <div className="flex flex-wrap gap-2">
      <NavLink to="/shift/volumes/stripping" className={cls}>Stripping</NavLink>
      <NavLink to="/shift/volumes/washing" className={cls}>Mining and washing</NavLink>
      <NavLink to="/shift/volumes/water" className={cls}>Water and power</NavLink>
      <NavLink to="/shift/volumes/blocks" className={cls}>Blocks</NavLink>
      <NavLink to="/shift/volumes/settings" className={cls}>Settings</NavLink>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Stripping
// ---------------------------------------------------------------------------
const blankStrip = () => ({ date: today(), shift: 'Day', block_id: '', area: '', machine_ids: [], truck_id: '', truck_loads: '', dump_place: '', topsoil: false, before: [], after: [], notes: '' })

export function validateStripping(r, trucks) {
  const e = {}
  if (!r.date) e.date = 'Date is required.'; else if (r.date > today()) e.date = 'Date cannot be in the future.'
  if (!r.block_id) e.block_id = 'Pick the block.'
  if (!String(r.area).trim()) e.area = 'Say which area of the block.'
  if (!r.truck_id) e.truck_id = 'Pick the truck.'
  else if (!trucks.find(t => t.id === r.truck_id)?.load_size_m3) e.truck_id = 'The Engineer has not set a load size for this truck (Settings).'
  if (r.truck_loads === '') e.truck_loads = 'Truck loads are required.'
  else if (Number(r.truck_loads) < 0) e.truck_loads = 'Truck loads cannot be negative.'
  else if (!Number.isInteger(Number(r.truck_loads))) e.truck_loads = 'Truck loads must be a whole number.'
  if (!String(r.dump_place).trim()) e.dump_place = 'Dump place is required.'
  return e
}

function Stripping() {
  const { user } = useAuth()
  const canWrite = can(user, 'production_write')
  const blocks = useRows('mine_blocks', { order: 'name', ascending: true })
  const eq = useRows('equipment', { order: 'id', ascending: true })
  const list = useRows('stripping_entries', { order: 'date' })
  const [f, setF] = useState(blankStrip())
  const [errs, setErrs] = useState({}); const [err, setErr] = useState(''); const [ok, setOk] = useState(''); const [open, setOpen] = useState(false)
  const set = (k, v) => setF(p => ({ ...p, [k]: v }))
  const trucks = (eq.rows || []).filter(isTruck)
  const truck = trucks.find(t => t.id === f.truck_id)
  const block = (blocks.rows || []).find(b => b.id === f.block_id)
  const volume = truck?.load_size_m3 && f.truck_loads !== '' && Number(f.truck_loads) >= 0 ? Number(f.truck_loads) * truck.load_size_m3 : null
  const bname = id => (blocks.rows || []).find(b => b.id === id)?.name || '—'

  async function save() {
    const e = validateStripping(f, trucks); setErrs(e); setErr(''); setOk('')
    if (Object.keys(e).length) return
    try {
      await opsInsert('stripping_entries', {
        date: f.date, shift: f.shift, block_id: f.block_id, area: f.area.trim(), machine_ids: f.machine_ids, truck_id: f.truck_id,
        truck_loads: Number(f.truck_loads), dump_place: f.dump_place.trim(), topsoil: f.topsoil,
        photos: { before: f.before, after: f.after }, notes: f.notes || null,
      })
      setOk('Stripping entry saved.'); setF(blankStrip()); setOpen(false); list.reload()
    } catch (x) { setErr(x.message) }
  }

  if (blocks.rows === null || eq.rows === null || list.rows === null) return <LoadingRecords />
  return (
    <div className="space-y-4">
      <SuccessBanner>{ok}</SuccessBanner>
      {list.err && <LoadError message={list.err} onRetry={list.reload} />}
      {canWrite && !open && <button onClick={() => setOpen(true)} className="btn-primary gap-1.5"><Plus size={16} /> New stripping entry</button>}
      {open && (
        <div className="card space-y-3">
          <h3 className="font-bold text-navy">Stripping entry</h3>
          <div className="grid grid-cols-2 gap-3">
            <Input label="Date" type="date" required max={today()} value={f.date} onChange={e => set('date', e.target.value)} error={errs.date} />
            <Select label="Shift" required options={SHIFT_TYPES} value={f.shift} onChange={e => set('shift', e.target.value)} />
            <Select label="Block" required placeholder="Pick block" options={blocks.rows.map(b => ({ value: b.id, label: b.name }))}
              value={f.block_id} onChange={e => set('block_id', e.target.value)} error={errs.block_id} />
            <Input label="Area" required value={f.area} onChange={e => set('area', e.target.value)} error={errs.area} placeholder="e.g. north strip" />
          </div>
          {block && !block.plan_approved && <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">Warning: the plan for block {block.name} is not approved yet.</p>}
          <fieldset>
            <legend className="form-label">Machines working</legend>
            <div className="flex flex-wrap gap-2">{eq.rows.filter(e => !isTruck(e)).map(e => {
              const on = f.machine_ids.includes(e.id)
              return <button type="button" key={e.id} aria-pressed={on} onClick={() => set('machine_ids', on ? f.machine_ids.filter(x => x !== e.id) : [...f.machine_ids, e.id])}
                className={`px-2.5 py-1 rounded-lg text-sm border ${on ? 'bg-navy text-white border-navy' : 'bg-white text-gray-700'}`}>{e.id}</button>
            })}</div>
          </fieldset>
          <div className="grid grid-cols-2 gap-3">
            <Select label="Truck" required placeholder="Pick truck" options={trucks.map(t => ({ value: t.id, label: eqLabel(t) }))}
              value={f.truck_id} onChange={e => set('truck_id', e.target.value)} error={errs.truck_id} />
            <Input label="Load size (from Engineer settings)" value={truck?.load_size_m3 ? `${truck.load_size_m3} m³` : 'Not set'} readOnly disabled />
            <NumberInput label="Truck loads" required min="0" step="1" value={f.truck_loads} onChange={e => set('truck_loads', e.target.value)} error={errs.truck_loads} />
            <div><p className="form-label">Volume stripped</p><p className="text-2xl font-bold text-navy" aria-live="polite">{m3(volume)}</p></div>
            <Input label="Dump place" required value={f.dump_place} onChange={e => set('dump_place', e.target.value)} error={errs.dump_place} />
            <label className="flex items-center gap-2 text-sm font-semibold mt-6"><input type="checkbox" checked={f.topsoil} onChange={e => set('topsoil', e.target.checked)} /> Topsoil stockpile (for rehabilitation)</label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <PhotoField label="Before photos" folder="stripping" bucket="ops-photos" paths={f.before} onChange={p => set('before', p)} />
            <PhotoField label="After photos" folder="stripping" bucket="ops-photos" paths={f.after} onChange={p => set('after', p)} />
          </div>
          <Input label="Notes" value={f.notes} onChange={e => set('notes', e.target.value)} />
          <ErrorBox>{err}</ErrorBox>
          <div className="flex gap-2"><button onClick={save} className="btn-primary flex-1">Save entry</button><button onClick={() => setOpen(false)} className="btn-outline">Cancel</button></div>
        </div>
      )}
      {list.rows.length === 0 ? <EmptyState title="No stripping entries yet" description="Record truck loads stripped per block." /> : (
        <div className="card overflow-x-auto p-0">
          <table className="w-full text-sm"><thead className="bg-gray-50 text-left"><tr>
            <th className="p-2">Date</th><th className="p-2">Shift</th><th className="p-2">Block / area</th><th className="p-2">Truck</th><th className="p-2 text-right">Loads</th><th className="p-2 text-right">Volume</th><th className="p-2">Dump</th></tr></thead>
            <tbody>{list.rows.map(r => <tr key={r.id} className="border-t">
              <td className="p-2">{r.date}</td><td className="p-2">{r.shift}</td><td className="p-2">{bname(r.block_id)} · {r.area}</td><td className="p-2">{r.truck_id}</td>
              <td className="p-2 text-right">{r.truck_loads}</td><td className="p-2 text-right font-semibold">{m3(r.volume_m3)}</td>
              <td className="p-2">{r.dump_place}{r.topsoil && <Badge color="green" className="ml-1">Topsoil</Badge>}</td></tr>)}</tbody>
          </table>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Mining and washing
// ---------------------------------------------------------------------------
const blankWash = () => ({ date: today(), shift: 'Day', block_id: '', truck_id: '', mined_loads: '', washed_loads: '', plant_start: '', plant_stop: '', feed_rate_m3h: '', water_used_m3: '', mat_change: false, tailings_area: '', stockpile_comment: '' })

export function validateWashing(r, { trucks, shiftHours, dayHoursSoFar = 0, stockAfter, isManager }) {
  const e = {}
  if (!r.date) e.date = 'Date is required.'; else if (r.date > today()) e.date = 'Date cannot be in the future.'
  if (!r.block_id) e.block_id = 'Pick the block.'
  if (!r.truck_id) e.truck_id = 'Pick the truck.'
  else if (!trucks.find(t => t.id === r.truck_id)?.load_size_m3) e.truck_id = 'The Engineer has not set a load size for this truck (Settings).'
  for (const k of ['mined_loads', 'washed_loads']) {
    const label = k === 'mined_loads' ? 'Gravel mined loads' : 'Gravel washed loads'
    if (r[k] === '') continue
    if (Number(r[k]) < 0) e[k] = `${label} cannot be negative.`
    else if (!Number.isInteger(Number(r[k]))) e[k] = `${label} must be a whole number.`
  }
  if (r.mined_loads === '' && r.washed_loads === '') e.mined_loads = 'Enter gravel mined or washed loads.'
  const h = plantHours(r.plant_start, r.plant_stop)
  if (h !== null && h > shiftHours) e.plant_stop = `Plant run hours (${h.toFixed(1)}) cannot be more than the ${shiftHours}-hour shift.`
  else if (h !== null && dayHoursSoFar + h > 24) e.plant_stop = 'Plant run hours cannot be more than 24 in one day.'
  for (const k of ['feed_rate_m3h', 'water_used_m3']) if (r[k] !== '' && Number(r[k]) < 0) e[k] = 'Cannot be negative.'
  if (stockAfter !== null && stockAfter < 0 && !e.mined_loads && !e.washed_loads) {
    if (!isManager) e.washed_loads = `This would make the block stockpile negative (${stockAfter.toFixed(1)} m³). Only the Manager can record it, with a comment.`
    else if (!String(r.stockpile_comment).trim()) e.stockpile_comment = 'The stockpile would be negative: write a comment.'
  }
  return e
}

function Washing() {
  const { user } = useAuth()
  const canWrite = can(user, 'production_write')
  const gold = seesGold(user)
  const isManager = user?.role === 'Manager'
  const isEngineer = user?.role === 'Engineer' || isManager
  const settings = useSetting()
  const blocks = useRows('mine_blocks', { order: 'name', ascending: true })
  const grades = useRows(gold ? 'mine_block_grades' : 'site_settings', { order: 'updated_at' })
  const eq = useRows('equipment', { order: 'id', ascending: true })
  const list = useRows('washing_entries', { order: 'date' })
  const [due, setDue] = useState(null)
  const [f, setF] = useState(blankWash())
  const [errs, setErrs] = useState({}); const [err, setErr] = useState(''); const [ok, setOk] = useState(''); const [open, setOpen] = useState(false)
  const set = (k, v) => setF(p => ({ ...p, [k]: v }))

  useEffect(() => { if (can(user, 'production_write') || gold) opsRpc('cleanup_due_status').then(r => setDue(r?.[0] || null)).catch(() => setDue(null)) }, [user, gold, list.rows])

  const trucks = (eq.rows || []).filter(isTruck)
  const truck = trucks.find(t => t.id === f.truck_id)
  const size = truck?.load_size_m3 || null
  const loads = v => (v === '' || Number(v) < 0 ? 0 : Number(v))
  const minedM3 = size ? loads(f.mined_loads) * size : 0
  const washedM3 = size ? loads(f.washed_loads) * size : 0
  const hours = plantHours(f.plant_start, f.plant_stop)
  const stockBefore = useMemo(() => (list.rows || []).filter(r => r.block_id === f.block_id).reduce((s, r) => s + Number(r.mined_m3 || 0) - Number(r.washed_m3 || 0), 0), [list.rows, f.block_id])
  const stockAfter = f.block_id && size ? stockBefore + minedM3 - washedM3 : null
  const dayHours = (list.rows || []).filter(r => r.date === f.date).reduce((s, r) => s + Number(r.plant_hours || 0), 0)
  const shiftHours = settings.get('shift_hours') || 12
  const grade = gold ? (grades.rows || []).find(g => g.block_id === f.block_id)?.expected_grade_g_m3 : null
  const bname = id => (blocks.rows || []).find(b => b.id === id)?.name || '—'

  async function save() {
    const e = validateWashing(f, { trucks, shiftHours, dayHoursSoFar: dayHours, stockAfter, isManager }); setErrs(e); setErr(''); setOk('')
    if (Object.keys(e).length) return
    try {
      await opsInsert('washing_entries', {
        date: f.date, shift: f.shift, block_id: f.block_id, truck_id: f.truck_id,
        mined_loads: Number(f.mined_loads || 0), washed_loads: Number(f.washed_loads || 0),
        plant_start: f.plant_start || null, plant_stop: f.plant_stop || null,
        feed_rate_m3h: f.feed_rate_m3h === '' ? null : Number(f.feed_rate_m3h), water_used_m3: f.water_used_m3 === '' ? null : Number(f.water_used_m3),
        mat_change: f.mat_change, tailings_area: f.tailings_area || null, stockpile_comment: f.stockpile_comment || null,
      })
      setOk('Mining and washing entry saved.'); setF(blankWash()); setOpen(false); list.reload()
    } catch (x) { setErr(x.message) }
  }
  async function checkStock(id) {
    setErr('')
    try { await opsRpc('check_stockpile', { p_id: id }); setOk('Stockpile checked.'); list.reload() } catch (x) { setErr(x.message) }
  }

  // stockpile running balance per block, in date order
  const withStock = useMemo(() => {
    const bal = {}
    return [...(list.rows || [])].sort((a, b) => (a.date + a.created_at).localeCompare(b.date + b.created_at)).map(r => {
      bal[r.block_id] = (bal[r.block_id] || 0) + Number(r.mined_m3 || 0) - Number(r.washed_m3 || 0)
      return { ...r, stock: bal[r.block_id] }
    }).reverse()
  }, [list.rows])

  if (blocks.rows === null || eq.rows === null || list.rows === null) return <LoadingRecords />
  return (
    <div className="space-y-4">
      <SuccessBanner>{ok}</SuccessBanner>
      {list.err && <LoadError message={list.err} onRetry={list.reload} />}
      {due && (
        <div className={`card text-sm flex flex-wrap gap-x-6 gap-y-1 ${due.is_due ? 'border-amber-400 bg-amber-50' : ''}`}>
          <strong className={due.is_due ? 'text-amber-900' : 'text-navy'}>{due.is_due ? 'Clean-up due' : 'Clean-up not due yet'}</strong>
          <span>Since last clean-up ({due.last_cleanup || 'none yet'}): {Number(due.plant_hours).toFixed(1)} plant hours, {m3(due.volume_washed_m3)} washed</span>
          <span className="text-gray-600">Due at {due.due_hours ?? '—'} h or {due.due_m3 ? m3(due.due_m3) : '—'}</span>
        </div>
      )}
      {canWrite && !open && <button onClick={() => setOpen(true)} className="btn-primary gap-1.5"><Plus size={16} /> New mining and washing entry</button>}
      {open && (
        <div className="card space-y-3">
          <h3 className="font-bold text-navy">Mining and washing entry</h3>
          <div className="grid grid-cols-2 gap-3">
            <Input label="Date" type="date" required max={today()} value={f.date} onChange={e => set('date', e.target.value)} error={errs.date} />
            <Select label="Shift" required options={SHIFT_TYPES} value={f.shift} onChange={e => set('shift', e.target.value)} />
            <Select label="Block" required placeholder="Pick block" options={blocks.rows.map(b => ({ value: b.id, label: b.name }))}
              value={f.block_id} onChange={e => set('block_id', e.target.value)} error={errs.block_id} />
            <Select label="Truck" required placeholder="Pick truck" options={trucks.map(t => ({ value: t.id, label: eqLabel(t) }))}
              value={f.truck_id} onChange={e => set('truck_id', e.target.value)} error={errs.truck_id} />
            <NumberInput label="Gravel mined loads" min="0" step="1" value={f.mined_loads} onChange={e => set('mined_loads', e.target.value)} error={errs.mined_loads} hint={size ? `= ${m3(minedM3)}` : undefined} />
            <NumberInput label="Gravel washed loads" min="0" step="1" value={f.washed_loads} onChange={e => set('washed_loads', e.target.value)} error={errs.washed_loads} hint={size ? `= ${m3(washedM3)}` : undefined} />
            <Input label="Plant start" type="time" value={f.plant_start} onChange={e => set('plant_start', e.target.value)} />
            <Input label="Plant stop" type="time" value={f.plant_stop} onChange={e => set('plant_stop', e.target.value)} error={errs.plant_stop} hint={hours !== null ? `${hours.toFixed(1)} plant hours` : undefined} />
            <NumberInput label="Feed rate" suffix="m³/h" min="0" value={f.feed_rate_m3h} onChange={e => set('feed_rate_m3h', e.target.value)} error={errs.feed_rate_m3h} />
            <NumberInput label="Water used" suffix="m³" min="0" value={f.water_used_m3} onChange={e => set('water_used_m3', e.target.value)} error={errs.water_used_m3} />
            <Input label="Tailings area" value={f.tailings_area} onChange={e => set('tailings_area', e.target.value)} />
            <label className="flex items-center gap-2 text-sm font-semibold mt-6"><input type="checkbox" checked={f.mat_change} onChange={e => set('mat_change', e.target.checked)} /> Sluice mat changed</label>
          </div>
          <div className="grid grid-cols-3 gap-3 bg-gray-50 rounded-xl p-3 text-sm" aria-live="polite">
            <div><p className="text-gray-600">Mined</p><p className="font-bold text-navy text-lg">{m3(minedM3)}</p></div>
            <div><p className="text-gray-600">Washed</p><p className="font-bold text-navy text-lg">{m3(washedM3)}</p></div>
            <div><p className="text-gray-600">Block stockpile after</p><p className={`font-bold text-lg ${stockAfter < 0 ? 'text-red-700' : 'text-navy'}`}>{stockAfter === null ? '—' : m3(stockAfter)}</p></div>
            {gold && <div className="col-span-3 border-t pt-2"><p className="text-gray-600">Expected gold (washed × block grade)</p>
              <p className="font-bold text-amber-800">{grade != null ? `${(washedM3 * grade).toFixed(2)} g at ${grade} g/m³` : 'Block grade not set'}</p></div>}
          </div>
          {stockAfter !== null && stockAfter < 0 && isManager &&
            <Input label="Manager comment (stockpile would be negative)" required value={f.stockpile_comment} onChange={e => set('stockpile_comment', e.target.value)} error={errs.stockpile_comment} />}
          <ErrorBox>{err}</ErrorBox>
          <div className="flex gap-2"><button onClick={save} className="btn-primary flex-1">Save entry</button><button onClick={() => setOpen(false)} className="btn-outline">Cancel</button></div>
        </div>
      )}
      {!open && <ErrorBox>{err}</ErrorBox>}
      {list.rows.length === 0 ? <EmptyState title="No mining and washing entries yet" description="Record gravel mined and washed per block." /> : (
        <div className="card overflow-x-auto p-0">
          <table className="w-full text-sm"><thead className="bg-gray-50 text-left"><tr>
            <th className="p-2">Date</th><th className="p-2">Shift</th><th className="p-2">Block</th><th className="p-2 text-right">Mined</th><th className="p-2 text-right">Washed</th>
            <th className="p-2 text-right">Plant h</th><th className="p-2 text-right">Stockpile</th><th className="p-2"></th></tr></thead>
            <tbody>{withStock.map(r => <tr key={r.id} className="border-t">
              <td className="p-2">{r.date}</td><td className="p-2">{r.shift}</td><td className="p-2">{bname(r.block_id)}{r.mat_change && <Badge color="blue" className="ml-1">Mat</Badge>}</td>
              <td className="p-2 text-right">{m3(r.mined_m3)}</td><td className="p-2 text-right font-semibold">{m3(r.washed_m3)}</td>
              <td className="p-2 text-right">{r.plant_hours ?? '—'}</td>
              <td className={`p-2 text-right ${r.stock < 0 ? 'text-red-700 font-semibold' : ''}`}>{m3(r.stock)}</td>
              <td className="p-2">{r.stockpile_comment && (r.stockpile_checked_by
                ? <Badge color="green">Checked by {r.stockpile_checked_by}</Badge>
                : isEngineer ? <button onClick={() => checkStock(r.id)} className="btn-outline py-1 px-2 text-xs">Check stockpile</button> : <Badge color="amber">Needs Engineer check</Badge>)}</td>
            </tr>)}</tbody>
          </table>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Water and power (Engineer owns it)
// ---------------------------------------------------------------------------
const blankWater = () => ({ date: today(), shift: 'Day', pump_hours: '', water_level: '', generator_id: '', generator_hours: '', generator_fuel_l: '', outage_minutes: '', notes: '' })

export function validateWater(r) {
  const e = {}
  if (!r.date) e.date = 'Date is required.'; else if (r.date > today()) e.date = 'Date cannot be in the future.'
  for (const [k, label] of [['pump_hours', 'Pump hours'], ['generator_hours', 'Generator hours']]) {
    if (r[k] === '') continue
    if (Number(r[k]) < 0) e[k] = `${label} cannot be negative.`; else if (Number(r[k]) > 24) e[k] = `${label} cannot be more than 24 in one day.`
  }
  if (r.generator_fuel_l !== '' && Number(r.generator_fuel_l) < 0) e.generator_fuel_l = 'Generator fuel cannot be negative.'
  if (Number(r.generator_fuel_l) > 0 && !r.generator_id) e.generator_id = 'Pick the generator so its fuel goes into fuel issues.'
  if (r.outage_minutes !== '' && (Number(r.outage_minutes) < 0 || Number(r.outage_minutes) > 1440)) e.outage_minutes = 'Outage minutes must be between 0 and 1,440.'
  return e
}

function WaterPower() {
  const { user } = useAuth()
  const canWrite = can(user, 'production_write')
  const eq = useRows('equipment', { order: 'id', ascending: true })
  const list = useRows('water_power_log', { order: 'date' })
  const [f, setF] = useState(blankWater())
  const [errs, setErrs] = useState({}); const [err, setErr] = useState(''); const [ok, setOk] = useState('')
  const set = (k, v) => setF(p => ({ ...p, [k]: v }))
  const gens = (eq.rows || []).filter(isGenerator)
  const num = v => (v === '' ? null : Number(v))

  async function save() {
    const e = validateWater(f); setErrs(e); setErr(''); setOk('')
    if (Object.keys(e).length) return
    try {
      await opsInsert('water_power_log', {
        date: f.date, shift: f.shift, pump_hours: num(f.pump_hours), water_level: f.water_level || null, generator_id: f.generator_id || null,
        generator_hours: num(f.generator_hours), generator_fuel_l: num(f.generator_fuel_l), outage_minutes: num(f.outage_minutes), notes: f.notes || null,
      })
      setOk(Number(f.generator_fuel_l) > 0 ? 'Saved. Generator fuel was also added to fuel issues.' : 'Water and power entry saved.'); setF(blankWater()); list.reload()
    } catch (x) { setErr(x.message) }
  }

  if (eq.rows === null || list.rows === null) return <LoadingRecords />
  return (
    <div className="space-y-4">
      <SuccessBanner>{ok}</SuccessBanner>
      {list.err && <LoadError message={list.err} onRetry={list.reload} />}
      {canWrite && (
        <div className="card space-y-3">
          <h3 className="font-bold text-navy">Water and power entry</h3>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Input label="Date" type="date" required max={today()} value={f.date} onChange={e => set('date', e.target.value)} error={errs.date} />
            <Select label="Shift" options={SHIFT_TYPES} value={f.shift} onChange={e => set('shift', e.target.value)} />
            <NumberInput label="Pump hours" min="0" max="24" value={f.pump_hours} onChange={e => set('pump_hours', e.target.value)} error={errs.pump_hours} />
            <Input label="Water source level" value={f.water_level} onChange={e => set('water_level', e.target.value)} placeholder="e.g. 1.2 m, low" />
            <Select label="Generator" placeholder="Pick generator" options={gens.map(g => ({ value: g.id, label: `${g.id} · ${g.type}` }))} value={f.generator_id} onChange={e => set('generator_id', e.target.value)} error={errs.generator_id} />
            <NumberInput label="Generator hours" min="0" max="24" value={f.generator_hours} onChange={e => set('generator_hours', e.target.value)} error={errs.generator_hours} />
            <NumberInput label="Generator fuel" suffix="L" min="0" value={f.generator_fuel_l} onChange={e => set('generator_fuel_l', e.target.value)} error={errs.generator_fuel_l} />
            <NumberInput label="Power outages" suffix="min" min="0" max="1440" step="1" value={f.outage_minutes} onChange={e => set('outage_minutes', e.target.value)} error={errs.outage_minutes} />
          </div>
          <Input label="Notes" value={f.notes} onChange={e => set('notes', e.target.value)} />
          <ErrorBox>{err}</ErrorBox>
          <button onClick={save} className="btn-primary">Save entry</button>
        </div>
      )}
      {list.rows.length === 0 ? <EmptyState title="No water and power entries yet" description="The Engineer records pump and generator hours each shift." /> : (
        <div className="card overflow-x-auto p-0">
          <table className="w-full text-sm"><thead className="bg-gray-50 text-left"><tr>
            <th className="p-2">Date</th><th className="p-2">Shift</th><th className="p-2 text-right">Pump h</th><th className="p-2">Water level</th><th className="p-2">Generator</th>
            <th className="p-2 text-right">Gen h</th><th className="p-2 text-right">Fuel L</th><th className="p-2 text-right">Outage min</th></tr></thead>
            <tbody>{list.rows.map(r => <tr key={r.id} className="border-t">
              <td className="p-2">{r.date}</td><td className="p-2">{r.shift}</td><td className="p-2 text-right">{r.pump_hours ?? '—'}</td><td className="p-2">{r.water_level || '—'}</td>
              <td className="p-2">{r.generator_id || '—'}</td><td className="p-2 text-right">{r.generator_hours ?? '—'}</td><td className="p-2 text-right">{r.generator_fuel_l ?? '—'}</td><td className="p-2 text-right">{r.outage_minutes ?? '—'}</td></tr>)}</tbody>
          </table>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Blocks: stripped against planned overburden; mined, washed, stockpile
// ---------------------------------------------------------------------------
function Blocks() {
  const { user } = useAuth()
  const isManager = user?.role === 'Manager'
  const canEdit = can(user, 'production_write')
  const vols = useRows('block_volumes', { order: 'name', ascending: true })
  const blocks = useRows('mine_blocks', { order: 'name', ascending: true })
  const [err, setErr] = useState(''); const [ok, setOk] = useState('')
  const run = async (fn, msg) => { setErr(''); try { await fn(); setOk(msg); vols.reload(); blocks.reload() } catch (x) { setErr(x.message) } }

  if (vols.rows === null || blocks.rows === null) return <LoadingRecords />
  if (vols.err) return <LoadError message={vols.err} onRetry={vols.reload} />
  if (!vols.rows.length) return <EmptyState title="No blocks yet" description="The Manager adds blocks in Gold room → Settings (and later Geology)." />
  return (
    <div className="space-y-3">
      <SuccessBanner>{ok}</SuccessBanner><ErrorBox>{err}</ErrorBox>
      {vols.rows.map(v => {
        const b = blocks.rows.find(x => x.id === v.block_id) || {}
        const pctDone = v.planned_overburden_m3 ? Math.min(100, (v.stripped_m3 / v.planned_overburden_m3) * 100) : null
        return (
          <div key={v.block_id} className="card space-y-2">
            <div className="flex items-center gap-2">
              <h3 className="font-bold text-navy flex-1">{v.name}</h3>
              <Badge color={b.plan_approved ? 'green' : 'amber'}>{b.plan_approved ? 'Plan approved' : 'Plan not approved'}</Badge>
              {isManager && <button onClick={() => run(() => opsUpdate('mine_blocks', { id: v.block_id }, { plan_approved: !b.plan_approved }), b.plan_approved ? 'Plan approval removed.' : 'Plan approved.')}
                className="btn-outline py-1 px-2 text-xs">{b.plan_approved ? 'Remove approval' : 'Approve plan'}</button>}
            </div>
            <div>
              <div className="flex justify-between text-sm"><span>Stripped {m3(v.stripped_m3)} of {v.planned_overburden_m3 ? m3(v.planned_overburden_m3) : 'plan not set'}</span>
                <strong>{pctDone === null ? '—' : `${pctDone.toFixed(0)}%`}</strong></div>
              <div className="h-2 bg-gray-100 rounded-full mt-1" role="progressbar" aria-valuenow={pctDone ?? 0} aria-valuemin={0} aria-valuemax={100} aria-label={`Stripping progress ${v.name}`}>
                <div className="h-2 bg-navy rounded-full" style={{ width: `${pctDone ?? 0}%` }} /></div>
            </div>
            <p className="text-sm text-gray-700">Mined {m3(v.mined_m3)} · Washed {m3(v.washed_m3)} · Stockpile <strong className={v.mined_m3 - v.washed_m3 < 0 ? 'text-red-700' : ''}>{m3(v.mined_m3 - v.washed_m3)}</strong></p>
            {canEdit && <form className="flex gap-2 items-center" onSubmit={e => {
              e.preventDefault(); const val = e.target.ob.value
              if (val === '' || Number(val) < 0) { setErr('Planned overburden must be zero or more.'); return }
              run(() => opsUpdate('mine_blocks', { id: v.block_id }, { planned_overburden_m3: Number(val) }), 'Planned overburden saved.')
            }}>
              <input name="ob" type="number" min="0" defaultValue={v.planned_overburden_m3 ?? ''} className="form-input w-36" aria-label={`Planned overburden for ${v.name}`} />
              <span className="text-sm text-gray-600">m³ planned overburden</span><button className="btn-outline py-1.5 px-3 text-sm">Save</button></form>}
          </div>
        )
      })}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Settings: daily washing target, shift hours, clean-up due, truck load sizes
// ---------------------------------------------------------------------------
const SETTING_LABELS = {
  daily_washing_target_m3: ['Daily washing target (mine plan)', 'm³'],
  shift_hours: ['Shift length', 'hours'],
  cleanup_due_hours: ['Clean-up due after', 'plant hours'],
  cleanup_due_m3: ['Clean-up due after', 'm³ washed'],
}
function Settings() {
  const { user } = useAuth()
  const canEdit = ['Manager', 'Engineer'].includes(user?.role)
  const settings = useSetting()
  const eq = useRows('equipment', { order: 'id', ascending: true })
  const [err, setErr] = useState(''); const [ok, setOk] = useState('')
  const run = async (fn, msg) => { setErr(''); try { await fn(); setOk(msg); settings.reload(); eq.reload() } catch (x) { setErr(x.message) } }

  if (settings.rows === null || eq.rows === null) return <LoadingRecords />
  return (
    <div className="space-y-4">
      <SuccessBanner>{ok}</SuccessBanner><ErrorBox>{err}</ErrorBox>
      <div className="card space-y-2">
        <h3 className="font-bold text-navy">Targets and limits</h3>
        {Object.entries(SETTING_LABELS).map(([k, [label, unit]]) => (
          <form key={k} className="flex items-center gap-2" onSubmit={e => {
            e.preventDefault(); const val = e.target.v.value
            if (val !== '' && Number(val) < 0) { setErr(`${label} cannot be negative.`); return }
            if (k === 'shift_hours' && (val === '' || Number(val) < 1 || Number(val) > 24)) { setErr('Shift length must be 1 to 24 hours.'); return }
            run(() => opsUpdate('site_settings', { key: k }, { value: val === '' ? null : Number(val), updated_at: new Date().toISOString() }), `${label} saved.`)
          }}>
            <label htmlFor={`s-${k}`} className="flex-1 text-sm font-semibold">{label}</label>
            <input id={`s-${k}`} name="v" type="number" min="0" step="any" disabled={!canEdit} defaultValue={settings.get(k) ?? ''} className="form-input w-32" />
            <span className="text-sm text-gray-600 w-24">{unit}</span>
            {canEdit && <button className="btn-outline py-1.5 px-3 text-sm">Save</button>}
          </form>
        ))}
      </div>
      <div className="card space-y-2">
        <h3 className="font-bold text-navy">Truck load sizes</h3>
        <p className="text-xs text-gray-600">Set by the Engineer. Stripping and washing forms use this size and cannot change it.</p>
        {eq.rows.filter(isTruck).length === 0 && <p className="text-sm text-gray-600">No trucks in the machine register yet.</p>}
        {eq.rows.filter(isTruck).map(t => (
          <form key={t.id} className="flex items-center gap-2" onSubmit={e => {
            e.preventDefault(); const val = e.target.v.value
            if (val === '' || Number(val) <= 0) { setErr('Load size must be more than zero.'); return }
            run(() => opsUpdate('equipment', { id: t.id }, { load_size_m3: Number(val) }), `Load size for ${t.id} saved.`)
          }}>
            <label htmlFor={`l-${t.id}`} className="flex-1 text-sm font-semibold">{t.id} · {t.type}</label>
            <input id={`l-${t.id}`} name="v" type="number" min="0" step="0.1" disabled={!canEdit} defaultValue={t.load_size_m3 ?? ''} className="form-input w-32" />
            <span className="text-sm text-gray-600 w-24">m³ per load</span>
            {canEdit && <button className="btn-outline py-1.5 px-3 text-sm">Save</button>}
          </form>
        ))}
      </div>
    </div>
  )
}

export default function Volumes() {
  return (
    <div className="space-y-4">
      <SubTabs />
      <Routes>
        <Route index element={<Navigate to="washing" replace />} />
        <Route path="stripping" element={<Stripping />} />
        <Route path="washing" element={<Washing />} />
        <Route path="water" element={<WaterPower />} />
        <Route path="blocks" element={<Blocks />} />
        <Route path="settings" element={<Settings />} />
      </Routes>
    </div>
  )
}
