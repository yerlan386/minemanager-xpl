// Stores: item register, movements (stock comes only from movements), monthly count with sign-off.
import { useState } from 'react'
import { format } from 'date-fns'
import { Plus } from 'lucide-react'
import { useRows } from '../../hooks/useRows'
import { opsInsert, opsUpdate } from '../../lib/ops'
import { today } from '../../lib/validate'
import { Input, Select, NumberInput } from '../../components/ui/FormField'
import { Badge } from '../../components/ui/Badge'
import { EmptyState } from '../../components/ui/EmptyState'
import { LoadingRecords, LoadError, SuccessBanner } from '../../components/ui/States'
import { ErrorBox, Table, num, fmt } from '../fleet/common'
import { useMoneyRole, usd, sameName } from '../finance/common'
import { DateText } from '../../components/ui/DateText'

const KINDS = ['Received', 'Issued', 'Returned']

export default function Stores() {
  const { name, storesWrite, isFinance, isManager } = useMoneyRole()
  const items = useRows('store_items', { order: 'name', ascending: true })
  const moves = useRows('store_movements', { order: 'created_at' })
  const counts = useRows('store_counts', { order: 'created_at' })
  const cats = useRows('cost_categories', { order: 'sort', ascending: true })
  const eq = useRows('equipment', { order: 'id', ascending: true, select: 'id,type' })
  const jobs = useRows('job_cards', { order: 'created_at', select: 'id,number,equipment_id,status,fault' })
  const blocks = useRows('mine_blocks', { order: 'name', ascending: true, select: 'id,name' })
  const [ni, setNi] = useState(null); const [mv, setMv] = useState(null); const [sel, setSel] = useState(null)
  const [cnt, setCnt] = useState({}); const [expl, setExpl] = useState({})
  const [month, setMonth] = useState(format(new Date(), 'yyyy-MM'))
  const [errs, setErrs] = useState({}); const [err, setErr] = useState(''); const [ok, setOk] = useState('')
  const run = async (fn, msg) => { setErr(''); setOk(''); try { await fn(); setOk(msg); items.reload(); moves.reload(); counts.reload() } catch (e) { setErr(e.message) } }

  if ([items, moves, counts].some(t => t.rows === null)) return <LoadingRecords />
  const item = id => items.rows.find(i => i.id === id) || {}
  const low = items.rows.filter(i => i.active && Number(i.current_stock) <= Number(i.min_stock) && Number(i.min_stock) > 0)
  const mvItem = mv ? item(mv.item_id) : null

  function saveMove() {
    const e = {}
    if (!mv.item_id) e.item_id = 'Pick the item.'
    if (!(num(mv.qty) > 0)) e.qty = 'Quantity must be more than zero.'
    else if (mv.kind === 'Issued' && num(mv.qty) > Number(mvItem.current_stock)) e.qty = `Only ${fmt(mvItem.current_stock)} ${mvItem.unit} in stock.`
    if (mv.kind === 'Issued' && !mv.person.trim()) e.person = 'Name the person who took it.'
    if (mv.kind !== 'Received' && !mv.reason.trim()) e.reason = 'Give the reason.'
    if (mv.date > today()) e.date = 'The date cannot be in the future.'
    setErrs(e); if (Object.keys(e).length) return
    run(async () => {
      await opsInsert('store_movements', { item_id: mv.item_id, date: mv.date, kind: mv.kind, qty: num(mv.qty), unit_price: num(mv.unit_price),
        person: mv.person.trim() || null, equipment_id: mv.equipment_id || null, job_card_id: mv.job_card_id || null, block_id: mv.block_id || null, reason: mv.reason.trim() || null })
      setMv(null)
    }, mv.kind === 'Issued' ? 'Issue recorded. Parts issued to a job card appear on the card.' : 'Movement recorded.')
  }

  const monthCounts = counts.rows.filter(c => c.month === `${month}-01`)
  return (
    <div className="space-y-4">
      <SuccessBanner>{ok}</SuccessBanner><ErrorBox>{err}</ErrorBox>
      {items.err && <LoadError message={items.err} onRetry={items.reload} />}
      {low.length > 0 && <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
        Below minimum: {low.map(i => `${i.name} (${fmt(i.current_stock)} of ${fmt(i.min_stock)} ${i.unit})`).join(', ')}. A purchase request was raised automatically for each.</div>}

      <div className="flex flex-wrap gap-2">
        {storesWrite && !mv && <button className="btn-primary gap-1.5 text-sm" onClick={() => { setMv({ item_id: sel || '', kind: 'Issued', date: today(), qty: '', unit_price: '', person: '', equipment_id: '', job_card_id: '', block_id: '', reason: '' }); setErrs({}) }}><Plus size={16} /> Record movement</button>}
        {storesWrite && !ni && <button className="btn-outline gap-1.5 text-sm" onClick={() => setNi({ name: '', unit: 'each', category: 'spares', min_stock: '', location: '', supplier: '', last_price: '' })}><Plus size={16} /> New item</button>}
      </div>

      {ni && <div className="card grid grid-cols-2 sm:grid-cols-4 gap-3 items-end">
        <Input label="Item name" required value={ni.name} onChange={e => setNi(p => ({ ...p, name: e.target.value }))} error={errs.name} />
        <Input label="Unit" value={ni.unit} onChange={e => setNi(p => ({ ...p, unit: e.target.value }))} />
        <Select label="Category" options={(cats.rows || []).map(c => ({ value: c.code, label: c.name }))} value={ni.category} onChange={e => setNi(p => ({ ...p, category: e.target.value }))} />
        <NumberInput label="Minimum stock" value={ni.min_stock} onChange={e => setNi(p => ({ ...p, min_stock: e.target.value }))} />
        <Input label="Location" value={ni.location} onChange={e => setNi(p => ({ ...p, location: e.target.value }))} />
        <Input label="Supplier" value={ni.supplier} onChange={e => setNi(p => ({ ...p, supplier: e.target.value }))} />
        <NumberInput label="Last price" prefix="$" value={ni.last_price} onChange={e => setNi(p => ({ ...p, last_price: e.target.value }))} />
        <div className="flex gap-2"><button className="btn-primary flex-1" onClick={() => {
          if (!ni.name.trim()) { setErrs({ name: 'Name is required.' }); return }
          run(async () => { await opsInsert('store_items', { ...ni, name: ni.name.trim(), min_stock: num(ni.min_stock) || 0, last_price: num(ni.last_price) }); setNi(null) }, 'Item added. Record a Received movement to put stock in.')
        }}>Save</button><button className="btn-outline" onClick={() => setNi(null)}>Cancel</button></div>
      </div>}

      {mv && <div className="card space-y-3">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Select label="Item" required placeholder="Pick item" options={items.rows.map(i => ({ value: i.id, label: `${i.name} (${fmt(i.current_stock)} ${i.unit})` }))} value={mv.item_id} onChange={e => setMv(p => ({ ...p, item_id: e.target.value }))} error={errs.item_id} />
          <Select label="Movement" options={KINDS} value={mv.kind} onChange={e => setMv(p => ({ ...p, kind: e.target.value }))} />
          <Input label="Date" type="date" max={today()} value={mv.date} onChange={e => setMv(p => ({ ...p, date: e.target.value }))} error={errs.date} />
          <NumberInput label="Quantity" suffix={mvItem?.unit} required value={mv.qty} onChange={e => setMv(p => ({ ...p, qty: e.target.value }))} error={errs.qty} />
          {mv.kind === 'Received' && <NumberInput label="Unit price" prefix="$" value={mv.unit_price} onChange={e => setMv(p => ({ ...p, unit_price: e.target.value }))} />}
          {mv.kind === 'Issued' && <>
            <Input label="Taken by" required value={mv.person} onChange={e => setMv(p => ({ ...p, person: e.target.value }))} error={errs.person} />
            <Select label="Machine" placeholder="—" options={(eq.rows || []).map(m => ({ value: m.id, label: `${m.id} · ${m.type}` }))} value={mv.equipment_id} onChange={e => setMv(p => ({ ...p, equipment_id: e.target.value }))} />
            <Select label="Job card" placeholder="—" options={(jobs.rows || []).filter(j => j.status !== 'Closed').map(j => ({ value: j.id, label: `#${j.number} ${j.equipment_id}: ${j.fault || ''}`.slice(0, 60) }))} value={mv.job_card_id} onChange={e => setMv(p => ({ ...p, job_card_id: e.target.value }))} />
            <Select label="Block" placeholder="—" options={(blocks.rows || []).map(b => ({ value: b.id, label: b.name }))} value={mv.block_id} onChange={e => setMv(p => ({ ...p, block_id: e.target.value }))} />
          </>}
          {mv.kind !== 'Received' && <Input label="Reason" required value={mv.reason} onChange={e => setMv(p => ({ ...p, reason: e.target.value }))} error={errs.reason} />}
        </div>
        {mvItem?.id && num(mv.qty) > 0 && <p className="text-sm" aria-live="polite">Stock after: <b>{fmt(Number(mvItem.current_stock) + (mv.kind === 'Issued' ? -1 : 1) * num(mv.qty))} {mvItem.unit}</b>{mv.kind === 'Issued' && Number(mvItem.current_stock) - num(mv.qty) <= Number(mvItem.min_stock) && Number(mvItem.min_stock) > 0 ? ' · at or below minimum: a purchase request will be raised' : ''}</p>}
        <div className="flex gap-2"><button className="btn-primary flex-1" onClick={saveMove}>Save movement</button><button className="btn-outline" onClick={() => setMv(null)}>Cancel</button></div>
      </div>}

      <section className="space-y-2"><h3 className="font-bold text-navy">Items</h3>
        {items.rows.length === 0 ? <EmptyState title="No store items" description="Add items, then record what comes in and goes out." /> :
          <Table head={['Item', 'Location', 'Supplier', { l: 'Last price', r: 1 }, { l: 'Min', r: 1 }, { l: 'In stock', r: 1 }, { l: 'Value', r: 1 }]}>
            {items.rows.map(i => { const isLow = Number(i.current_stock) <= Number(i.min_stock) && Number(i.min_stock) > 0; return [
              <tr key={i.id} className={`border-t cursor-pointer ${sel === i.id ? 'bg-blue-50' : ''}`} onClick={() => setSel(sel === i.id ? null : i.id)}>
                <td className="p-2 font-semibold">{i.name}</td><td className="p-2">{i.location || '—'}</td><td className="p-2">{i.supplier || '—'}</td>
                <td className="p-2 text-right">{usd(i.last_price)}</td><td className="p-2 text-right">{fmt(i.min_stock)}</td>
                <td className="p-2 text-right font-semibold">{fmt(i.current_stock)} {i.unit} {isLow && <Badge color="red">Low</Badge>}</td>
                <td className="p-2 text-right">{usd(Number(i.current_stock) * Number(i.last_price || 0))}</td>
              </tr>,
              sel === i.id && <tr key={i.id + 'm'}><td colSpan={7} className="bg-slate p-2">
                <table className="w-full text-xs"><tbody>
                  {moves.rows.filter(m => m.item_id === i.id).map(m => <tr key={m.id} className="border-t">
                    <td className="p-1"><DateText iso={m.date} /></td><td className="p-1 font-semibold">{m.kind}</td><td className="p-1 text-right">{m.kind === 'Issued' ? '-' : ''}{fmt(m.qty)}</td>
                    <td className="p-1">{[m.person, m.equipment_id, m.reason].filter(Boolean).join(' · ')}</td><td className="p-1 text-right">{usd(m.value)}</td><td className="p-1 text-gray-500">{m.created_by}</td></tr>)}
                </tbody></table></td></tr>,
            ] })}
          </Table>}
      </section>

      <section className="space-y-2">
        <div className="flex items-end gap-3"><h3 className="font-bold text-navy flex-1">Monthly stock count</h3>
          <Input label="Month" type="month" value={month} onChange={e => setMonth(e.target.value)} /></div>
        <Table head={['Item', { l: 'System', r: 1 }, { l: 'Counted', r: 1 }, { l: 'Variance', r: 1 }, 'Engineer explanation', 'Finance sign-off']}>
          {items.rows.map(i => { const c = monthCounts.find(x => x.item_id === i.id); return (
            <tr key={i.id} className="border-t align-top">
              <td className="p-2">{i.name}</td>
              <td className="p-2 text-right">{fmt(c ? c.system_qty : i.current_stock)}</td>
              <td className="p-2 text-right">{c ? fmt(c.counted_qty) : storesWrite ? <span className="flex gap-1 justify-end">
                <input type="number" min="0" className="form-input w-20 text-right py-1" aria-label={`${i.name} counted`} value={cnt[i.id] ?? ''} onChange={e => setCnt(x => ({ ...x, [i.id]: e.target.value }))} />
                <button className="btn-outline text-xs py-1" onClick={() => { if (cnt[i.id] === undefined || cnt[i.id] === '' || num(cnt[i.id]) < 0) { setErr('Enter the quantity counted.'); return }
                  run(() => opsInsert('store_counts', { month: `${month}-01`, item_id: i.id, counted_qty: num(cnt[i.id]) }), `${i.name} counted.`) }}>Save</button></span> : '—'}</td>
              <td className={`p-2 text-right ${c && Number(c.variance) ? 'text-red-700 font-semibold' : ''}`}>{c ? fmt(c.variance) : ''}</td>
              <td className="p-2">{c && (c.explanation || (Number(c.variance) && storesWrite && !c.signed_by ? <span className="flex gap-1">
                <input className="form-input py-1 text-xs" aria-label={`${i.name} explanation`} value={expl[c.id] || ''} onChange={e => setExpl(x => ({ ...x, [c.id]: e.target.value }))} />
                <button className="btn-outline text-xs py-1" onClick={() => run(() => opsUpdate('store_counts', { id: c.id }, { explanation: expl[c.id] || '' }), 'Explanation saved.')}>Save</button></span> : ''))}</td>
              <td className="p-2">{c && (c.signed_by ? <span className="text-xs">Signed by {c.signed_by}</span>
                : (isFinance || isManager) && !sameName(c.counted_by, name) ? <button className="btn-primary text-xs py-1" disabled={Number(c.variance) !== 0 && !c.explanation}
                  onClick={() => run(() => opsUpdate('store_counts', { id: c.id }, { signed_by: name }), 'Count signed off. Stock set to the counted quantity.')}>Sign off</button>
                : <span className="text-xs text-gray-500">Waiting for Finance</span>)}</td>
            </tr>) })}
        </Table>
      </section>
    </div>
  )
}
