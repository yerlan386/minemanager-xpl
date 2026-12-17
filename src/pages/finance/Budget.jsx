// Budget against actual, costs with drill-down, commitments, unpaid invoices, income,
// monthly result, month close and export. Totals come from the server views.
import { useEffect, useMemo, useState } from 'react'
import { differenceInDays, format, parseISO } from 'date-fns'
import { Download, Lock } from 'lucide-react'
import { useRows } from '../../hooks/useRows'
import { opsInsert, opsUpdate, opsRpc } from '../../lib/ops'
import { NumberInput, Input } from '../../components/ui/FormField'
import { Badge } from '../../components/ui/Badge'
import { LoadingRecords, SuccessBanner } from '../../components/ui/States'
import { ErrorBox, Table, num, fmt } from '../fleet/common'
import { useClosedMonth } from './period'
import { useMoneyRole, useSettings, usd, moneyColor, downloadCsv } from './common'
import { DateText } from '../../components/ui/DateText'

const monthEnd = m => format(new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0), 'yyyy-MM-dd')

function useMonthCosts(month) {
  const costs = useRows('cost_entries', { order: 'date' })
  const rows = month ? (costs.rows || []).filter(c => c.date && c.date >= `${month}-01` && c.date <= monthEnd(month)) : []
  return { ...costs, month: rows }
}

export function BudgetActual() {
  const { isManager, isFinance } = useMoneyRole()
  const closedYm = useClosedMonth()
  const [month, setMonth] = useState('')
  useEffect(() => { if (!month && closedYm) setMonth(closedYm) }, [closedYm, month])
  const cats = useRows('cost_categories', { order: 'sort', ascending: true })
  const budgets = useRows('budgets', { order: 'month' })
  const costs = useMonthCosts(month)
  const [edit, setEdit] = useState({}); const [open, setOpen] = useState(null)
  const [err, setErr] = useState(''); const [ok, setOk] = useState('')
  const canEdit = isManager || isFinance

  if (cats.rows === null || budgets.rows === null || costs.rows === null) return <LoadingRecords />
  const b = c => budgets.rows.find(x => x.month === `${month}-01` && x.category === c)
  const lines = cats.rows.map(c => {
    const actual = costs.month.filter(x => x.category === c.code && !x.is_setup).reduce((s, x) => s + Number(x.amount || 0), 0)
    const budget = b(c.code)
    const amount = budget ? Number(budget.amount) : null
    return { ...c, actual, budget, amount, variance: amount === null ? null : amount - actual, pct: amount ? Math.round((amount - actual) / amount * 1000) / 10 : null }
  })
  const tot = lines.reduce((s, l) => ({ budget: s.budget + (l.amount || 0), actual: s.actual + l.actual }), { budget: 0, actual: 0 })
  async function save(c) {
    const v = edit[c.code] || {}
    setErr(''); setOk('')
    try {
      if (c.budget) await opsUpdate('budgets', { id: c.budget.id }, { amount: num(v.amount ?? c.amount), finance_comment: v.comment ?? c.budget.finance_comment })
      else await opsInsert('budgets', { month: `${month}-01`, category: c.code, amount: num(v.amount), finance_comment: v.comment || null })
      setEdit(e => ({ ...e, [c.code]: undefined })); setOk(`${c.name} budget saved.`); budgets.reload()
    } catch (e) { setErr(e.message) }
  }
  return (
    <div className="space-y-3">
      <div className="flex items-end gap-3"><Input label="Month" type="month" value={month} onChange={e => e.target.value && setMonth(e.target.value)} />
        <p className="text-sm text-gray-600 pb-3">Operating costs only. Set-up costs show in the monthly result.</p></div>
      <SuccessBanner>{ok}</SuccessBanner><ErrorBox>{err}</ErrorBox>
      <Table head={['Category', { l: 'Budget', r: 1 }, { l: 'Actual', r: 1 }, { l: 'Variance', r: 1 }, { l: '%', r: 1 }, 'Finance comment', '']}
        foot={<tfoot><tr className="border-t font-bold"><td className="p-2">Total</td><td className="p-2 text-right">{usd(tot.budget)}</td><td className="p-2 text-right">{usd(tot.actual)}</td><td className="p-2 text-right">{usd(tot.budget - tot.actual)}</td><td colSpan={3} /></tr></tfoot>}>
        {lines.map(l => { const e = edit[l.code]; return [
          <tr key={l.code} className="border-t">
            <td className="p-2 font-semibold">{l.name}{l.accounting_code && <span className="text-xs text-gray-500"> · {l.accounting_code}</span>}</td>
            <td className="p-2 text-right">{e ? <input className="form-input w-24 text-right" type="number" value={e.amount ?? (l.amount ?? '')} onChange={ev => setEdit(x => ({ ...x, [l.code]: { ...e, amount: ev.target.value } }))} aria-label={`${l.name} budget`} /> : usd(l.amount)}</td>
            <td className="p-2 text-right"><button className="underline text-navy" onClick={() => setOpen(open === l.code ? null : l.code)} disabled={!l.actual}>{usd(l.actual)}</button></td>
            <td className={`p-2 text-right ${l.variance < 0 ? 'text-red-700 font-semibold' : ''}`}>{usd(l.variance)}</td>
            <td className={`p-2 text-right ${l.pct < 0 ? 'text-red-700' : ''}`}>{l.pct === null ? '—' : `${l.pct}%`}</td>
            <td className="p-2">{e ? <input className="form-input" value={e.comment ?? (l.budget?.finance_comment || '')} onChange={ev => setEdit(x => ({ ...x, [l.code]: { ...e, comment: ev.target.value } }))} aria-label={`${l.name} comment`} /> : (l.budget?.finance_comment || '')}</td>
            <td className="p-2">{canEdit && (e ? <button className="btn-primary text-xs py-1" onClick={() => save(l)}>Save</button>
              : <button className="btn-outline text-xs py-1" onClick={() => setEdit(x => ({ ...x, [l.code]: {} }))}>Edit</button>)}</td>
          </tr>,
          open === l.code && <tr key={l.code + 'd'}><td colSpan={7} className="bg-slate p-2">
            <EntryList rows={costs.month.filter(x => x.category === l.code && !x.is_setup)} /></td></tr>,
        ] })}
      </Table>
    </div>
  )
}

function EntryList({ rows }) {
  return (
    <table className="w-full text-xs"><tbody>
      {rows.map(r => <tr key={r.source + r.id} className="border-t"><td className="p-1"><DateText iso={r.date} /></td><td className="p-1">{r.source}</td><td className="p-1">{r.supplier}</td><td className="p-1">{r.description}</td>
        <td className="p-1">{r.equipment_id || ''}</td><td className="p-1 text-right font-semibold">{usd(r.amount)}</td>
        <td className="p-1">{r.currency !== 'USD' ? `${r.currency} ${r.original_amount} @ ${r.exchange_rate}` : ''}</td></tr>)}
    </tbody></table>
  )
}

export function MonthResult() {
  const { isManager, isFinance } = useMoneyRole()
  const closedYm = useClosedMonth()
  const [month, setMonth] = useState('')
  useEffect(() => { if (!month && closedYm) setMonth(closedYm) }, [closedYm, month])
  const [sum, setSum] = useState(null); const [err, setErr] = useState(''); const [ok, setOk] = useState(''); const [note, setNote] = useState('')
  const closed = useRows('finance_month_close', { order: 'month' })
  const costs = useMonthCosts(month)
  const commit = useRows('commitments', { order: 'created_at' })
  const purchases = useRows('purchase_requests', { order: 'invoice_date', ascending: true })
  const hire = useRows('hire_invoices', { order: 'period_to', ascending: true })
  const income = useRows('income_entries', { order: 'date' })
  const cats = useRows('cost_categories', { order: 'sort', ascending: true })
  useEffect(() => {
    setSum(null); setErr('')
    if (!month) return
    opsRpc('finance_month_summary', { p_month: `${month}-01` }).then(r => setSum(r?.[0] || null)).catch(e => setErr(e.message))
  }, [month])
  const isClosed = (closed.rows || []).some(c => c.month === `${month}-01`)
  const unpaid = useMemo(() => [
    ...(purchases.rows || []).filter(p => p.status === 'Invoiced').map(p => ({ id: p.id, who: p.supplier, ref: `PO ${p.po_number} · inv ${p.invoice_no}`, date: p.invoice_date, amount: p.invoice_amount })),
    ...(hire.rows || []).filter(h => h.status !== 'Paid').map(h => ({ id: h.id, who: h.supplier, ref: `Hire ${h.equipment_id} · inv ${h.invoice_no}`, date: h.period_to, amount: h.invoice_amount })),
  ].map(u => ({ ...u, age: differenceInDays(new Date(), parseISO(u.date)) })).sort((a, b) => b.age - a.age), [purchases.rows, hire.rows])

  function exportMonth() {
    const code = c => (cats.rows || []).find(k => k.code === c)?.accounting_code || c
    downloadCsv(`njeni-costs-${month}.csv`, costs.month.map(r => ({ date: r.date, source: r.source, category: r.category, accounting_code: code(r.category),
      supplier: r.supplier, description: r.description, amount_usd: r.amount, currency: r.currency, original_amount: r.original_amount, exchange_rate: r.exchange_rate ?? '',
      setup: r.is_setup ? 'yes' : 'no', machine: r.equipment_id || '', status: r.status })))
  }
  const tile = (label, v, sub) => <div className="card"><p className="text-sm text-gray-600">{label}</p><p className="text-xl font-bold text-navy">{v}</p>{sub && <p className="text-xs text-gray-500">{sub}</p>}</div>
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <Input label="Month" type="month" value={month} onChange={e => e.target.value && setMonth(e.target.value)} />
        {isClosed ? <Badge color="gray" className="mb-3"><Lock size={12} className="inline" /> Closed: only correcting entries</Badge> : null}
        <button onClick={exportMonth} className="btn-outline gap-1.5 text-sm mb-1" disabled={!costs.month.length}><Download size={16} /> Export costs (CSV)</button>
      </div>
      <SuccessBanner>{ok}</SuccessBanner><ErrorBox>{err}</ErrorBox>
      {sum ? <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {tile('Gold sold', `${fmt(sum.gold_sold_g, 2)} g`, usd(sum.gold_income))}
        {tile('Operating costs', usd(sum.operating_costs))}
        {tile('Set-up costs', usd(sum.setup_costs))}
        {tile('Field cash balance', usd(sum.field_cash), 'at month end')}
        {tile('Washed', `${fmt(sum.washed_m3)} m³`, sum.cost_per_m3 ? `${usd(sum.cost_per_m3)} per m³` : 'cost per m³: no volume')}
        {tile('Gold recovered', `${fmt(sum.grams_recovered, 2)} g`, sum.cost_per_gram ? `${usd(sum.cost_per_gram)} per gram` : 'cost per gram: no gold closed')}
      </div> : !err && <LoadingRecords />}

      <section className="space-y-2"><h3 className="font-bold text-navy">Commitments (approved, not yet invoiced)</h3>
        {(commit.rows || []).length === 0 ? <p className="text-sm text-gray-600">None.</p> :
          <Table head={['No.', 'Item', 'Supplier / PO', 'Status', { l: 'Amount', r: 1 }]}>
            {commit.rows.map(c => <tr key={c.id} className="border-t"><td className="p-2">{c.number}</td><td className="p-2">{c.item}</td><td className="p-2">{c.supplier || '—'} {c.po_number && `· ${c.po_number}`}</td><td className="p-2"><Badge color={moneyColor(c.status)}>{c.status}</Badge></td><td className="p-2 text-right">{usd(c.amount)}</td></tr>)}
          </Table>}
      </section>
      <section className="space-y-2"><h3 className="font-bold text-navy">Unpaid invoices by age</h3>
        {unpaid.length === 0 ? <p className="text-sm text-gray-600">None.</p> :
          <Table head={['Supplier', 'Reference', 'Date', { l: 'Days', r: 1 }, { l: 'Amount', r: 1 }]}>
            {unpaid.map(u => <tr key={u.id} className="border-t"><td className="p-2">{u.who}</td><td className="p-2">{u.ref}</td><td className="p-2"><DateText iso={u.date} /></td><td className={`p-2 text-right ${u.age > 30 ? 'text-red-700 font-semibold' : ''}`}>{u.age}</td><td className="p-2 text-right">{usd(u.amount)}</td></tr>)}
          </Table>}
      </section>
      <section className="space-y-2"><h3 className="font-bold text-navy">Gold sales income</h3>
        {(income.rows || []).length === 0 ? <p className="text-sm text-gray-600">No gold sales yet. Sales closed in the Gold Room appear here automatically.</p> :
          <Table head={['Date', 'Buyer', { l: 'Grams', r: 1 }, { l: 'Sale', r: 1 }, { l: 'Received', r: 1 }, 'Payment']}>
            {income.rows.map(i => <tr key={i.id} className="border-t"><td className="p-2"><DateText iso={i.date} /></td><td className="p-2">{i.buyer}</td><td className="p-2 text-right">{fmt(i.weight_sold_g, 2)}</td><td className="p-2 text-right">{usd(i.amount)}</td><td className="p-2 text-right">{usd(i.payment_received)}</td>
              <td className="p-2"><Badge color={{ Matched: 'green', Unpaid: 'amber', Difference: 'red' }[i.payment_match]}>{i.payment_match}</Badge></td></tr>)}
          </Table>}
      </section>

      {(isFinance || isManager) && <section className="card space-y-2">
        <h3 className="font-bold text-navy">Close {month}</h3>
        <p className="text-sm text-gray-700">After closing, entries dated in this month cannot be changed and new ones must be marked as corrections. All field cash for the month must be checked first.</p>
        {isClosed ? <p className="text-sm font-semibold">Closed by {(closed.rows.find(c => c.month === `${month}-01`) || {}).closed_by}.</p> : <div className="flex gap-2 items-end">
          <Input label="Note" value={note} onChange={e => setNote(e.target.value)} />
          <button className="btn-primary mb-1" onClick={async () => {
            setErr(''); setOk('')
            try { await opsRpc('finance_close_month', { p_month: `${month}-01`, p_note: note || null }); setOk(`${month} closed.`); closed.reload() } catch (e) { setErr(e.message) }
          }}>Close month</button></div>}
      </section>}
    </div>
  )
}

export function FinanceSettings() {
  const { isManager, isFinance } = useMoneyRole()
  const s = useSettings()
  const cats = useRows('cost_categories', { order: 'sort', ascending: true })
  const [v, setV] = useState({}); const [err, setErr] = useState(''); const [ok, setOk] = useState('')
  if (s.rows === null || cats.rows === null) return <LoadingRecords />
  const canEdit = isManager || isFinance
  const KEYS = [['approval_limit_manager', 'Manager may approve purchases up to'], ['approval_limit_finance', 'Finance may approve purchases up to'],
    ['receipt_required_above', 'Receipt photo required above'], ['fuel_gap_limit_l', 'Fuel dip gap that alerts (litres)']]
  const save = async (fn, msg) => { setErr(''); setOk(''); try { await fn(); setOk(msg); s.reload(); cats.reload() } catch (e) { setErr(e.message) } }
  return (
    <div className="space-y-4">
      <SuccessBanner>{ok}</SuccessBanner><ErrorBox>{err}</ErrorBox>
      <section className="card space-y-3"><h3 className="font-bold text-navy">Limits</h3>
        <p className="text-sm text-gray-600">Above the Finance limit a purchase needs both the Manager and Finance.</p>
        {KEYS.map(([k, label]) => <div key={k} className="flex items-end gap-2">
          <NumberInput label={label} prefix={k === 'fuel_gap_limit_l' ? undefined : '$'} suffix={k === 'fuel_gap_limit_l' ? 'L' : undefined} disabled={!canEdit}
            value={v[k] ?? (s.map[k] ?? '')} onChange={e => setV(x => ({ ...x, [k]: e.target.value }))} />
          {canEdit && v[k] !== undefined && <button className="btn-primary mb-1" onClick={() => save(() => opsUpdate('site_settings', { key: k }, { value: num(v[k]), updated_at: new Date().toISOString() }), `${label} saved.`)}>Save</button>}
        </div>)}
      </section>
      <section className="card space-y-2"><h3 className="font-bold text-navy">Cost categories and accounting codes</h3>
        <p className="text-sm text-gray-600">The export uses these codes so it matches the accounting system.</p>
        {cats.rows.map(c => <div key={c.code} className="flex items-end gap-2">
          <p className="w-32 pb-3 font-semibold">{c.name}</p>
          <Input label="Accounting code" disabled={!canEdit} value={v['c_' + c.code] ?? (c.accounting_code || '')} onChange={e => setV(x => ({ ...x, ['c_' + c.code]: e.target.value }))} />
          {canEdit && v['c_' + c.code] !== undefined && <button className="btn-primary mb-1" onClick={() => save(() => opsUpdate('cost_categories', { code: c.code }, { accounting_code: v['c_' + c.code] || null }), 'Code saved.')}>Save</button>}
        </div>)}
      </section>
    </div>
  )
}
