// Field cash: floats, expenses with receipts, Finance check, replenishment and weekly count.
// Every rule is also enforced on the server (v1_step6_finance.sql); the screen only warns early.
import { useMemo, useState } from 'react'
import { Plus, AlertTriangle } from 'lucide-react'
import { useRows } from '../../hooks/useRows'
import { opsInsert, opsUpdate } from '../../lib/ops'
import { today } from '../../lib/validate'
import { Input, Select, NumberInput } from '../../components/ui/FormField'
import { PhotoField } from '../../components/ui/PhotoField'
import { Badge } from '../../components/ui/Badge'
import { EmptyState } from '../../components/ui/EmptyState'
import { LoadingRecords, LoadError, SuccessBanner } from '../../components/ui/States'
import { ErrorBox, Table, num } from '../fleet/common'
import { useMoneyRole, useSettings, usd, moneyColor, sameName, CURRENCIES } from './common'
import { showDate } from '../../lib/dates'

const EMPTY_EXP = { date: today(), currency: 'USD', original_amount: '', exchange_rate: '', category: '', supplier: '', purpose: '',
  block_id: '', equipment_id: '', is_setup: false, receipt: [], no_receipt_reason: '' }

export default function FieldCash() {
  const { name, isManager, isFinance } = useMoneyRole()
  const floats = useRows('cash_float_position', { order: 'holder', ascending: true })
  const exps = useRows('cash_expenses', { order: 'date' })
  const reps = useRows('cash_replenishments', { order: 'created_at' })
  const counts = useRows('cash_counts', { order: 'date' })
  const cats = useRows('cost_categories', { order: 'sort', ascending: true })
  const blocks = useRows('mine_blocks', { order: 'name', ascending: true, select: 'id,name' })
  const eq = useRows('equipment', { order: 'id', ascending: true, select: 'id,type' })
  const settings = useSettings()
  const [sel, setSel] = useState(null)
  const [nf, setNf] = useState(null); const [x, setX] = useState(null); const [dup, setDup] = useState(false)
  const [rep, setRep] = useState(''); const [cnt, setCnt] = useState(null); const [note, setNote] = useState({})
  const [errs, setErrs] = useState({}); const [err, setErr] = useState(''); const [ok, setOk] = useState('')
  const reloadAll = () => { floats.reload(); exps.reload(); reps.reload(); counts.reload() }
  const run = async (fn, msg) => { setErr(''); setOk(''); try { await fn(); setOk(msg); reloadAll() } catch (e) { setErr(e.message) } }

  const receiptLimit = settings.map.receipt_required_above ?? 20
  const fl = (floats.rows || []).find(f => f.id === sel) || (floats.rows || [])[0]
  const usdPreview = x ? (x.currency === 'USD' ? num(x.original_amount) : (num(x.original_amount) && num(x.exchange_rate) ? Math.round(num(x.original_amount) / num(x.exchange_rate) * 100) / 100 : null)) : null
  const myExp = (exps.rows || []).filter(e => fl && e.float_id === fl.id)
  const unchecked = myExp.filter(e => e.status !== 'Checked')
  const countPreview = cnt && fl ? Math.round((num(cnt.cash_counted) - Number(fl.balance)) * 100) / 100 : null

  const dupOf = useMemo(() => x && usdPreview != null ? (exps.rows || []).find(e => e.date === x.date && Number(e.amount) === usdPreview
    && sameName(e.supplier, x.supplier)) : null, [x, usdPreview, exps.rows])

  function saveExpense() {
    const e = {}
    if (!x.date) e.date = 'Date is required.'
    else if (x.date > today()) e.date = 'The date cannot be in the future.'
    if (!(num(x.original_amount) > 0)) e.original_amount = 'Amount must be more than zero.'
    if (x.currency !== 'USD' && !(num(x.exchange_rate) > 0)) e.exchange_rate = `Give the rate: how many ${x.currency} for 1 USD.`
    if (!x.category) e.category = 'Pick the category.'
    if (!x.supplier.trim()) e.supplier = 'Supplier is required.'
    if (!x.purpose.trim()) e.purpose = 'Say what it was for.'
    if (!x.receipt.length && usdPreview > receiptLimit) e.receipt = `A receipt photo is required above ${usd(receiptLimit)}.`
    if (!x.receipt.length && usdPreview <= receiptLimit && !x.no_receipt_reason.trim()) e.no_receipt_reason = 'No receipt: give the reason.'
    if (usdPreview > Number(fl.balance)) e.original_amount = `Only ${usd(fl.balance)} left in this float.`
    setErrs(e); if (Object.keys(e).length) return
    if (dupOf && !dup) { setDup(true); return }
    run(async () => {
      await opsInsert('cash_expenses', {
        float_id: fl.id, date: x.date, currency: x.currency, original_amount: num(x.original_amount),
        exchange_rate: x.currency === 'USD' ? null : num(x.exchange_rate), category: x.category, supplier: x.supplier.trim(),
        purpose: x.purpose.trim(), block_id: x.block_id || null, equipment_id: x.equipment_id || null, is_setup: x.is_setup,
        receipt_photo: x.receipt[0] || null, no_receipt_reason: x.receipt.length ? null : x.no_receipt_reason.trim(), duplicate_ok: dup,
      })
      setX(null); setDup(false)
    }, 'Expense saved. Finance will check it.')
  }

  if ([floats, exps, reps, counts, cats].some(t => t.rows === null)) return <LoadingRecords />
  const catName = c => (cats.rows.find(k => k.code === c) || {}).name || c
  return (
    <div className="space-y-4">
      <SuccessBanner>{ok}</SuccessBanner><ErrorBox>{err}</ErrorBox>
      {floats.err && <LoadError message={floats.err} onRetry={floats.reload} />}

      <section className="space-y-2">
        <div className="flex items-center"><h3 className="font-bold text-navy flex-1">Cash floats</h3>
          {!nf && <button onClick={() => setNf({ holder: '', limit_amount: '', opening_balance: '' })} className="btn-outline gap-1.5 text-sm"><Plus size={16} /> New float</button>}</div>
        {nf && <div className="card grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
          <Input label="Holder" required value={nf.holder} onChange={e => setNf(p => ({ ...p, holder: e.target.value }))} error={errs.holder} />
          <NumberInput label="Limit" prefix="$" required value={nf.limit_amount} onChange={e => setNf(p => ({ ...p, limit_amount: e.target.value }))} error={errs.limit_amount} />
          <NumberInput label="Opening balance" prefix="$" value={nf.opening_balance} onChange={e => setNf(p => ({ ...p, opening_balance: e.target.value }))} />
          <div className="flex gap-2"><button className="btn-primary flex-1" onClick={() => {
            const e = {}; if (!nf.holder.trim()) e.holder = 'Holder is required.'
            if (!(num(nf.limit_amount) > 0)) e.limit_amount = 'Limit must be more than zero.'
            else if (num(nf.opening_balance) > num(nf.limit_amount)) e.limit_amount = 'Opening balance cannot be above the limit.'
            setErrs(e); if (Object.keys(e).length) return
            run(async () => { await opsInsert('cash_floats', { holder: nf.holder.trim(), limit_amount: num(nf.limit_amount), opening_balance: num(nf.opening_balance) || 0 }); setNf(null) }, 'Float opened.')
          }}>Save</button><button className="btn-outline" onClick={() => setNf(null)}>Cancel</button></div>
        </div>}
        {floats.rows.length === 0 ? <EmptyState title="No cash float yet" description="Open a float for the person who holds site cash." /> :
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {floats.rows.map(f => {
              const low = Number(f.balance) <= Number(f.limit_amount) * 0.1
              return (
                <button key={f.id} onClick={() => setSel(f.id)} className={`card text-left ${fl?.id === f.id ? 'ring-2 ring-navy' : ''}`}>
                  <p className="text-sm text-gray-600">{f.holder}</p>
                  <p className="text-2xl font-bold text-navy">{usd(f.balance)}</p>
                  <p className="text-xs text-gray-600">Limit {usd(f.limit_amount)} · unchecked {usd(f.unchecked_amount)} · last count {f.last_count || 'never'}</p>
                  {low && <p className="text-xs font-semibold text-red-700 mt-1 flex gap-1"><AlertTriangle size={14} /> Float almost spent: request replenishment</p>}
                </button>
              )
            })}
          </div>}
      </section>

      {fl && <>
        <section className="space-y-2">
          <div className="flex items-center"><h3 className="font-bold text-navy flex-1">Expenses · {fl.holder}</h3>
            {!x && <button onClick={() => { setX({ ...EMPTY_EXP }); setDup(false); setErrs({}) }} className="btn-primary gap-1.5 text-sm"><Plus size={16} /> Add expense</button>}</div>
          {x && <div className="card space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <Input label="Date" type="date" required max={today()} value={x.date} onChange={e => setX(p => ({ ...p, date: e.target.value }))} error={errs.date} />
              <Select label="Currency" options={CURRENCIES} value={x.currency} onChange={e => setX(p => ({ ...p, currency: e.target.value }))} />
              <NumberInput label="Amount" prefix={x.currency === 'USD' ? '$' : undefined} suffix={x.currency !== 'USD' ? x.currency : undefined} required value={x.original_amount} onChange={e => setX(p => ({ ...p, original_amount: e.target.value }))} error={errs.original_amount} />
              {x.currency !== 'USD' && <NumberInput label={`Rate (${x.currency} per 1 USD)`} required value={x.exchange_rate} onChange={e => setX(p => ({ ...p, exchange_rate: e.target.value }))} error={errs.exchange_rate} hint={usdPreview != null ? `= ${usd(usdPreview)}` : ''} />}
              <Select label="Category" required placeholder="Pick category" options={cats.rows.map(c => ({ value: c.code, label: c.name }))} value={x.category} onChange={e => setX(p => ({ ...p, category: e.target.value }))} error={errs.category} />
              <Input label="Supplier" required value={x.supplier} onChange={e => setX(p => ({ ...p, supplier: e.target.value }))} error={errs.supplier} />
              <Input label="Purpose" required value={x.purpose} onChange={e => setX(p => ({ ...p, purpose: e.target.value }))} error={errs.purpose} />
              <Select label="Block" placeholder="Not for a block" options={(blocks.rows || []).map(b => ({ value: b.id, label: b.name }))} value={x.block_id} onChange={e => setX(p => ({ ...p, block_id: e.target.value }))} />
              <Select label="Machine" placeholder="Not for a machine" options={(eq.rows || []).map(m => ({ value: m.id, label: `${m.id} · ${m.type}` }))} value={x.equipment_id} onChange={e => setX(p => ({ ...p, equipment_id: e.target.value }))} />
              <label className="flex items-center gap-2 text-sm pt-6"><input type="checkbox" checked={x.is_setup} onChange={e => setX(p => ({ ...p, is_setup: e.target.checked }))} /> Set-up cost (not operating)</label>
            </div>
            <PhotoField label={`Receipt photo${usdPreview > receiptLimit ? ' (required)' : ''}`} required={usdPreview > receiptLimit} folder="receipts" bucket="ops-photos" paths={x.receipt} onChange={p => setX(v => ({ ...v, receipt: p.slice(-1) }))} error={errs.receipt} />
            {!x.receipt.length && !(usdPreview > receiptLimit) && <Input label="Reason there is no receipt" required value={x.no_receipt_reason} onChange={e => setX(p => ({ ...p, no_receipt_reason: e.target.value }))} error={errs.no_receipt_reason} />}
            {dup && dupOf && <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              Possible duplicate: {usd(dupOf.amount)} to {dupOf.supplier} on {dupOf.date} is already recorded. Press Save again only if this is a second, real payment.</div>}
            <div className="flex gap-2"><button onClick={saveExpense} className="btn-primary flex-1">{dup ? 'Save anyway' : 'Save expense'}</button><button onClick={() => setX(null)} className="btn-cancel">Cancel</button></div>
          </div>}
          {myExp.length === 0 ? <EmptyState title="No expenses on this float" description="Each expense needs a receipt photo above the limit." /> : (
            <Table head={['Date', 'Supplier / purpose', 'Category', { l: 'USD', r: 1 }, 'Original', 'Receipt', 'Status', '']}>
              {myExp.map(e => (
                <tr key={e.id} className="border-t align-top">
                  <td className="p-2 whitespace-nowrap">{e.date}{e.is_correction && <Badge color="gray" className="ml-1">Correction</Badge>}</td>
                  <td className="p-2"><p className="font-semibold">{e.supplier}</p><p className="text-gray-600">{e.purpose}</p><p className="text-xs text-gray-600">by {e.created_by}</p></td>
                  <td className="p-2">{catName(e.category)}{e.is_setup && <span className="text-xs text-gray-600"> · set-up</span>}</td>
                  <td className="p-2 text-right font-semibold">{usd(e.amount)}</td>
                  <td className="p-2 text-xs">{e.currency === 'USD' ? '—' : `${e.currency} ${e.original_amount} @ ${e.exchange_rate} (${e.rate_set_by})`}</td>
                  <td className="p-2 text-xs">{e.receipt_photo ? 'Photo' : <span title={e.no_receipt_reason}>None: {e.no_receipt_reason}</span>}</td>
                  <td className="p-2"><Badge color={moneyColor(e.status)}>{e.status}</Badge>{e.query_note && <p className="text-xs text-red-700">{e.query_note}</p>}{e.checked_by && <p className="text-xs text-gray-600">{e.checked_by}</p>}</td>
                  <td className="p-2">{(isFinance || isManager) && e.status !== 'Checked' && !sameName(e.created_by, name) && (
                    <div className="flex flex-col gap-1 min-w-[9rem]">
                      <button className="btn-primary text-xs py-1" onClick={() => run(() => opsUpdate('cash_expenses', { id: e.id }, { status: 'Checked' }), 'Expense checked.')}>Check</button>
                      <input className="form-input text-xs py-1" placeholder="What is wrong?" value={note[e.id] || ''} onChange={ev => setNote(n => ({ ...n, [e.id]: ev.target.value }))} />
                      <button className="btn-outline text-xs py-1" onClick={() => run(() => opsUpdate('cash_expenses', { id: e.id }, { status: 'Queried', query_note: note[e.id] || '' }), 'Expense queried.')}>Query</button>
                    </div>)}</td>
                </tr>
              ))}
            </Table>
          )}
        </section>

        <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="space-y-2">
            <h3 className="font-bold text-navy">Replenishment</h3>
            <div className="card space-y-2">
              <p className="text-sm text-gray-700">Balance {usd(fl.balance)} of {usd(fl.limit_amount)} limit. {unchecked.length ? `${unchecked.length} expense(s) still to be checked by Finance.` : 'All expenses checked.'}</p>
              <div className="flex gap-2 items-end">
                <NumberInput label="Amount to request" prefix="$" value={rep} onChange={e => setRep(e.target.value)} hint={`Up to ${usd(Number(fl.limit_amount) - Number(fl.balance))}`} />
                <button className="btn-primary mb-1" onClick={() => {
                  if (!(num(rep) > 0)) { setErr('Give the amount to request.'); return }
                  if (num(rep) + Number(fl.balance) > Number(fl.limit_amount)) { setErr(`This would take the float above its ${usd(fl.limit_amount)} limit.`); return }
                  run(async () => { await opsInsert('cash_replenishments', { float_id: fl.id, amount: num(rep) }); setRep('') }, 'Replenishment requested. Finance approves it.')
                }}>Request</button>
              </div>
            </div>
            {(reps.rows || []).filter(r => r.float_id === fl.id).map(r => (
              <div key={r.id} className="card text-sm flex flex-wrap items-center gap-2">
                <div className="flex-1"><p className="font-semibold">{usd(r.amount)} <Badge color={moneyColor(r.status)}>{r.status}</Badge></p>
                  <p className="text-xs text-gray-600">Asked by {r.requested_by} · balance then {usd(r.balance_at_request)} · checked expenses behind it {usd(r.checked_total)}{r.approved_by ? ` · ${r.status === 'Rejected' ? 'rejected' : 'approved'} by ${r.approved_by}` : ''}</p>
                  {r.reject_reason && <p className="text-xs text-red-700">{r.reject_reason}</p>}</div>
                {r.status === 'Requested' && (isFinance || isManager) && !sameName(r.requested_by, name) && <>
                  <button className="btn-primary text-xs py-1" onClick={() => run(() => opsUpdate('cash_replenishments', { id: r.id }, { status: 'Approved' }), 'Replenishment approved.')}>Approve</button>
                  <button className="btn-outline text-xs py-1" onClick={() => { const why = window.prompt('Reason for rejecting'); if (why) run(() => opsUpdate('cash_replenishments', { id: r.id }, { status: 'Rejected', reject_reason: why }), 'Replenishment rejected.') }}>Reject</button></>}
                {r.status === 'Approved' && <button className="btn-outline text-xs py-1" onClick={() => run(() => opsUpdate('cash_replenishments', { id: r.id }, { status: 'Received' }), 'Cash received: float balance updated.')}>Cash received</button>}
              </div>
            ))}
          </div>

          <div className="space-y-2">
            <div className="flex items-center"><h3 className="font-bold text-navy flex-1">Weekly cash count</h3>
              {!cnt && <button className="btn-outline text-sm" onClick={() => setCnt({ date: today(), cash_counted: '', explanation: '' })}>Count cash</button>}</div>
            {cnt && <div className="card space-y-2">
              <div className="grid grid-cols-2 gap-3">
                <Input label="Date" type="date" max={today()} value={cnt.date} onChange={e => setCnt(p => ({ ...p, date: e.target.value }))} />
                <NumberInput label="Cash counted" prefix="$" required value={cnt.cash_counted} onChange={e => setCnt(p => ({ ...p, cash_counted: e.target.value }))} />
              </div>
              {cnt.cash_counted !== '' && <p className={`text-sm font-semibold ${countPreview ? 'text-red-700' : 'text-green-700'}`} aria-live="polite">Book balance {usd(fl.balance)} · difference {usd(countPreview)}</p>}
              {countPreview ? <Input label="Explanation for the difference" required value={cnt.explanation} onChange={e => setCnt(p => ({ ...p, explanation: e.target.value }))} /> : null}
              <div className="flex gap-2"><button className="btn-primary flex-1" onClick={() => {
                if (cnt.cash_counted === '' || num(cnt.cash_counted) < 0) { setErr('Give the cash counted.'); return }
                if (countPreview && !cnt.explanation.trim()) { setErr('Write an explanation for the difference.'); return }
                run(async () => { await opsInsert('cash_counts', { float_id: fl.id, date: cnt.date, cash_counted: num(cnt.cash_counted), explanation: cnt.explanation || null }); setCnt(null) }, 'Cash count saved.')
              }}>Save count</button><button className="btn-outline" onClick={() => setCnt(null)}>Cancel</button></div>
            </div>}
            {(counts.rows || []).filter(c => c.float_id === fl.id).map(c => (
              <div key={c.id} className="card text-sm"><p className="font-semibold">{showDate(c.date)}: counted {usd(c.cash_counted)}, book {usd(c.expected)}, difference <span className={Number(c.difference) ? 'text-red-700' : 'text-green-700'}>{usd(c.difference)}</span></p>
                {c.explanation && <p className="text-xs text-gray-600">{c.explanation}</p>}<p className="text-xs text-gray-600">by {c.counted_by}</p></div>
            ))}
          </div>
        </section>
      </>}
    </div>
  )
}
