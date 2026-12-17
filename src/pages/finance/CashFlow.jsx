// CF Zimb: the monthly cash-flow statement, added up from the cash book lines.
// Same lines and order as the CF Zimb sheet; each month split Cash / Bank / Total.
import { useEffect, useMemo, useState } from 'react'
import { useRows } from '../../hooks/useRows'
import { useLang } from '../../i18n/LanguageContext'
import { Input } from '../../components/ui/FormField'
import { Modal } from '../../components/ui/Modal'
import { EmptyState } from '../../components/ui/EmptyState'
import { LoadingRecords, LoadError } from '../../components/ui/States'
import { Table } from '../fleet/common'
import { usd } from './common'
import { useClosedMonth } from './period'
import { buildTree, cashFlow, monthsBetween, monthLabel, loadTransactions, ledgerOf, r2 } from './cashbook'
import { DateText } from '../../components/ui/DateText'

const amt = v => (v ? usd(v) : '–')

export default function CashFlow() {
  const { lang } = useLang()
  const accounts = useRows('fin_accounts', { order: 'sort', ascending: true })
  const totals = useRows('fin_month_totals', { order: 'period', ascending: true })
  const tree = useMemo(() => buildTree(accounts.rows || [], lang), [accounts.rows, lang])
  const [from, setFrom] = useState(''); const [to, setTo] = useState('')
  const [split, setSplit] = useState(true); const [hideEmpty, setHideEmpty] = useState(false)
  const [drill, setDrill] = useState(null)

  const dataMonths = useMemo(() => [...new Set((totals.rows || []).map(t => String(t.period).slice(0, 7)))].sort(), [totals.rows])
  // first month with lines up to the last closed period (see period.js)
  const closedYm = useClosedMonth()
  useEffect(() => {
    if (!from && closedYm && dataMonths.length) { setFrom(dataMonths[0] < closedYm ? dataMonths[0] : closedYm); setTo(closedYm) }
  }, [dataMonths, from, closedYm])

  if (accounts.rows === null || totals.rows === null) return <LoadingRecords />
  if (accounts.err || totals.err) return <LoadError message={accounts.err || totals.err} onRetry={() => { accounts.reload(); totals.reload() }} />
  if (!dataMonths.length || !from) return <EmptyState title="No cash book lines yet" description="The statement fills in from the lines in the Cash book." />

  const months = monthsBetween(from, to < from ? from : to)
  const cf = cashFlow(tree, totals.rows, months)
  const sides = split ? ['cash', 'bank', 'total'] : ['total']
  const sideName = { cash: 'Cash', bank: 'Bank', total: 'Total' }
  const lines = tree.ordered.filter(a => a.kind !== 'opening')
  const periodValue = (code, ch) => r2(months.reduce((s, m) => s + cf.value(m, ch, code), 0))
  const periodSums = ch => {
    const first = cf.sums(months[0], ch), last = cf.sums(months[months.length - 1], ch)
    const receipts = r2(months.reduce((s, m) => s + cf.sums(m, ch).receipts, 0)), disposal = r2(months.reduce((s, m) => s + cf.sums(m, ch).disposal, 0))
    return { opening: first.opening, receipts, disposal, flow: r2(receipts - disposal), closing: last.closing, check: r2(first.opening + receipts - disposal - last.closing) }
  }
  const visible = lines.filter(a => !hideEmpty || a.kind === 'group' && a.depth === 0 || months.some(m => cf.value(m, 'total', a.code)) || periodValue(a.code, 'cash') || periodValue(a.code, 'bank'))
  const head = ['Title of articles', ...months.flatMap(m => sides.map(s => ({ l: split ? `${monthLabel(m)} · ${sideName[s]}` : monthLabel(m), r: 1 }))), { l: `Total ${months.length > 1 ? `${monthLabel(months[0])} – ${monthLabel(months[months.length - 1])}` : monthLabel(months[0])}`, r: 1 }]
  const sumRow = (label, key, cls = '') => (
    <tr className={`border-t ${cls}`}>
      <td className="p-2 font-bold">{label}</td>
      {months.flatMap(m => sides.map(s => { const v = cf.sums(m, s)[key]; return <td key={m + s} className={`p-2 text-right font-semibold ${key === 'check' && v ? 'text-red-700' : ''} ${v < 0 ? 'text-red-700' : ''}`}>{key === 'check' ? (v ? usd(v) : '0') : amt(v)}</td> }))}
      <td className="p-2 text-right font-bold">{(() => { const v = periodSums('total')[key]; return key === 'check' ? (v ? usd(v) : '0') : amt(v) })()}</td>
    </tr>
  )

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <Input label="From month" type="month" value={from} onChange={e => e.target.value && setFrom(e.target.value)} />
        <Input label="To month" type="month" value={to} onChange={e => e.target.value && setTo(e.target.value)} />
        <label className="flex items-center gap-2 text-sm pb-3"><input type="checkbox" checked={split} onChange={e => setSplit(e.target.checked)} /> Show Cash and Bank columns</label>
        <label className="flex items-center gap-2 text-sm pb-3"><input type="checkbox" checked={hideEmpty} onChange={e => setHideEmpty(e.target.checked)} /> Hide empty lines</label>
      </div>
      <p className="text-sm text-gray-600">Cash flow · Celestium Corporate (Zimbabwe). Added up from the cash book: Cash = money held by employees (Expenses EMPL and Cash in), Bank = Expenses Bank. Click a line to see its transactions.</p>
      <Table exportName={`cf-zimb-${from}-${to}`} head={head}>
        {visible.map(a => {
          const top = a.depth === 0, grp = a.kind === 'group'
          return (
            <tr key={a.code} className={`border-t ${top ? 'bg-navy/5' : ''}`}>
              <td className={`p-2 ${grp ? 'font-bold' : ''}`} style={{ paddingLeft: `${0.5 + a.depth * 1}rem` }}>
                <button className="text-left hover:underline" onClick={() => setDrill(a)}>{top ? `*${a.label}` : a.label}</button></td>
              {months.flatMap(m => sides.map(s => { const v = cf.value(m, s, a.code); return <td key={m + s} className={`p-2 text-right ${grp ? 'font-semibold' : ''} ${v < 0 ? 'text-red-700' : ''}`}>{amt(v)}</td> }))}
              <td className={`p-2 text-right ${grp ? 'font-bold' : 'font-semibold'}`}>{amt(periodValue(a.code, 'cash') + periodValue(a.code, 'bank'))}</td>
            </tr>
          )
        })}
        {sumRow('Total Outflow/Inflow', 'flow', 'border-t-2')}
        {sumRow('Opening Balance', 'opening')}
        {sumRow('Closing Balance', 'closing', 'bg-teal/10')}
        {sumRow('Checks (should be 0)', 'check', 'text-xs')}
      </Table>
      <Drill acc={drill} tree={tree} from={months[0]} to={months[months.length - 1]} onClose={() => setDrill(null)} />
    </div>
  )
}

function Drill({ acc, tree, from, to, onClose }) {
  const [rows, setRows] = useState(null); const [err, setErr] = useState('')
  useEffect(() => {
    if (!acc) return
    setRows(null); setErr('')
    loadTransactions(from, to).then(setRows).catch(e => { setErr(e.message); setRows([]) })
  }, [acc, from, to])
  if (!acc) return null
  const under = c => { let x = c; while (x) { if (x === acc.code) return true; x = tree.byCode[x]?.parent_code } return false }
  const list = (rows || []).filter(t => under(t.account_code))
  const tin = r2(list.reduce((s, t) => s + Number(t.cash_in), 0)), tout = r2(list.reduce((s, t) => s + Number(t.cash_out), 0))
  return (
    <Modal open onClose={onClose} title={acc.label} size="xl">
      {err && <LoadError message={err} />}
      {rows === null ? <LoadingRecords /> : list.length === 0 ? <EmptyState title="No lines" description="Nothing was booked to this line in these months." /> :
        <Table exportName={`cf-line-${acc.code}`} head={['Date', 'Sheet', 'Holder', 'Description', 'Budget item', { l: 'Cash in', r: 1 }, { l: 'Cash out', r: 1 }]}
          foot={<tfoot><tr className="border-t font-bold"><td className="p-2" colSpan={5}>{`${list.length} lines`}</td><td className="p-2 text-right">{usd(tin)}</td><td className="p-2 text-right">{usd(tout)}</td></tr></tfoot>}>
          {list.map(t => <tr key={t.id} className="border-t">
            <td className="p-2 whitespace-nowrap"><DateText iso={t.txn_date} /></td><td className="p-2 text-xs">{ledgerOf(t.ledger).label}</td>
            <td className="p-2" data-no-translate>{t.channel === 'bank' ? '' : (t.employee || '—')}</td><td className="p-2" data-no-translate>{t.description}</td>
            <td className="p-2 text-xs">{tree.label(t.account_code)}</td>
            <td className="p-2 text-right">{Number(t.cash_in) ? usd(t.cash_in) : ''}</td><td className="p-2 text-right">{Number(t.cash_out) ? usd(t.cash_out) : ''}</td></tr>)}
        </Table>}
    </Modal>
  )
}
