// Finance main page: the month's summary report and graphs, built from the cash book
// (fin_month_totals, fin_holder_month and the month's lines). Manager and Finance only.
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ResponsiveContainer, ComposedChart, BarChart, Bar, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, Cell, ReferenceLine,
} from 'recharts'
import { useRows } from '../../hooks/useRows'
import { useLang } from '../../i18n/LanguageContext'
import { Input } from '../../components/ui/FormField'
import { EmptyState } from '../../components/ui/EmptyState'
import { LoadingRecords, LoadError } from '../../components/ui/States'
import { usd } from './common'
import { useClosedMonth } from './period'
import { MonthPicker, thisYm } from './MonthPicker'
import { buildTree, cashFlow, monthsBetween, monthLabel, loadTransactions, r2 } from './cashbook'

const C = { navy: '#0A2E4F', teal: '#1FB5A0', amber: '#F5A003', slate: '#94A3B8', red: '#DC2626' }
// Spending groups shown in the graphs, in CF Zimb order (one colour each).
// Spending groups use navy, blue and grey only, so teal and amber keep meaning money in and money out.
const GROUPS = [
  { code: '2.1.1', color: '#0A2E4F' },     // Production costs
  { code: '2.1.2.01', color: '#2F6EA5' },  // Wages
  { code: '2.1.2.02', color: '#6B9BC9' },  // Admin
  { code: '2.1.2.03', color: '#A9C6E3' },  // Taxes
  { code: '2.2.1', color: '#475569' },     // CAPEX
  { code: '2.2.2', color: '#94A3B8' },     // Other fixed assets
  { code: '2.2.3', color: '#D1D9E2' },     // Imprest
]
const RU = {
  Received: 'Поступило', Spent: 'Израсходовано', 'Closing balance': 'Остаток на конец', Cash: 'Наличные', Bank: 'Банк',
  Amount: 'Сумма', Balance: 'Остаток',
}
const short = v => {
  const n = Number(v) || 0, a = Math.abs(n)
  return a >= 1000 ? `${n < 0 ? '-' : ''}$${(a / 1000).toLocaleString(undefined, { maximumFractionDigits: a >= 10000 ? 0 : 1 })}k` : `${n < 0 ? '-' : ''}$${Math.round(a)}`
}
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0)

function Tile({ label, value, sub, tone = 'navy' }) {
  const color = { navy: 'text-navy', teal: 'text-teal-700', amber: 'text-amber-700', red: 'text-red-700' }[tone]
  return (
    <div className="bg-white rounded-xl border p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-gray-600">{label}</p>
      <p className={`mt-1 text-2xl font-bold font-display ${color}`}>{value}</p>
      {sub && <p className="mt-1 text-xs text-gray-600">{sub}</p>}
    </div>
  )
}
function Panel({ title, note, children, className = '' }) {
  return (
    <section className={`bg-white rounded-xl border p-4 ${className}`}>
      <h2 className="font-bold text-navy">{title}</h2>
      {note && <p className="text-xs text-gray-600 mb-2">{note}</p>}
      {children}
    </section>
  )
}

export default function FinanceOverview() {
  const { lang } = useLang()
  const tr = s => (lang === 'ru' && RU[s]) || s
  const accounts = useRows('fin_accounts', { order: 'sort', ascending: true })
  const totals = useRows('fin_month_totals', { order: 'period', ascending: true })
  const holders = useRows('fin_holder_month', { order: 'period', ascending: true })
  const tree = useMemo(() => buildTree(accounts.rows || [], lang), [accounts.rows, lang])
  const dataMonths = useMemo(() => [...new Set((totals.rows || []).map(t => String(t.period).slice(0, 7)))].sort(), [totals.rows])
  const closedYm = useClosedMonth()
  const [ym, setYm] = useState('')
  // open on this month (the same month the Dashboard shows); with no lines yet this month, the newest month with lines
  useEffect(() => { if (!ym && closedYm && dataMonths.length) setYm(dataMonths.includes(thisYm()) ? thisYm() : dataMonths[dataMonths.length - 1]) }, [closedYm, dataMonths, ym])
  const [lines, setLines] = useState(null)
  useEffect(() => {
    if (!ym) return
    let live = true; setLines(null)
    loadTransactions(ym, ym).then(r => live && setLines(r)).catch(() => live && setLines([]))
    return () => { live = false }
  }, [ym])

  if (accounts.rows === null || totals.rows === null || holders.rows === null) return <LoadingRecords />
  const err = accounts.err || totals.err || holders.err
  if (err) return <LoadError message={err} onRetry={() => { accounts.reload(); totals.reload(); holders.reload() }} />
  if (!dataMonths.length || !ym) {
    return <EmptyState title="No cash book lines yet" description="The summary and graphs fill in from the lines in the Cash book." />
  }

  // Months on the graphs: first month with data to the chosen month (at most the last 12).
  const last = ym > dataMonths[dataMonths.length - 1] ? ym : dataMonths[dataMonths.length - 1]
  const months = monthsBetween(dataMonths[0] < ym ? dataMonths[0] : ym, last).slice(-12)
  const cf = cashFlow(tree, totals.rows, months)
  const cur = cf.sums(ym, 'total'), cash = cf.sums(ym, 'cash'), bank = cf.sums(ym, 'bank')
  const prevYm = months[months.indexOf(ym) - 1]
  const prev = prevYm ? cf.sums(prevYm, 'total') : null

  const flowData = months.map(m => {
    const s = cf.sums(m, 'total')
    return { m: monthLabel(m), [tr('Received')]: s.receipts, [tr('Spent')]: s.disposal, [tr('Closing balance')]: s.closing }
  })
  const groupName = c => tree.label(c)
  const groupsUsed = GROUPS.filter(g => tree.byCode[g.code] && months.some(m => cf.value(m, 'total', g.code)))
  const spendData = months.map(m => Object.fromEntries([['m', monthLabel(m)], ...groupsUsed.map(g => [groupName(g.code), cf.value(m, 'total', g.code)])]))
  const monthGroups = GROUPS.filter(g => tree.byCode[g.code]).map(g => ({ ...g, name: groupName(g.code), v: cf.value(ym, 'total', g.code) }))
    .filter(g => g.v)

  // Top budget items this month (lowest CF lines that carry money).
  const items = tree.ordered.filter(a => a.kind === 'expense' || a.kind === 'imprest')
    .map(a => ({ code: a.code, name: a.label, cash: cf.value(ym, 'cash', a.code), bank: cf.value(ym, 'bank', a.code) }))
    .map(a => ({ ...a, total: r2(a.cash + a.bank) })).filter(a => a.total).sort((a, b) => b.total - a.total)
  const topItems = items.slice(0, 10)
  const opDisposal = cf.value(ym, 'total', '2.1') || 0

  // Cash each holder has at the end of the chosen month (all lines up to then).
  const holderBal = {}
  for (const h of holders.rows) {
    if (h.channel !== 'cash' || String(h.period).slice(0, 7) > ym) continue
    holderBal[h.holder] = r2((holderBal[h.holder] || 0) + Number(h.cash_in) - Number(h.cash_out))
  }
  const holderData = Object.entries(holderBal).map(([name, v]) => ({ name, v })).filter(h => h.v).sort((a, b) => b.v - a.v)

  // Receipts this month (cash spent by employees).
  const spentLines = (lines || []).filter(l => l.ledger === 'employee' && Number(l.cash_out) > 0 && tree.byCode[l.account_code]?.kind === 'expense')
  const spentTotal = r2(spentLines.reduce((s, l) => s + Number(l.cash_out), 0))
  const noReceipt = spentLines.filter(l => (l.receipt || '').toLowerCase() !== 'yes')
  const noReceiptTotal = r2(noReceipt.reduce((s, l) => s + Number(l.cash_out), 0))
  const biggest = [...(lines || [])].filter(l => Number(l.cash_out) > 0 && tree.byCode[l.account_code]?.kind === 'expense')
    .sort((a, b) => Number(b.cash_out) - Number(a.cash_out)).slice(0, 8)

  const delta = (a, b) => (b === undefined || b === null ? null : r2(a - b))
  const deltaText = d => (d === null ? '' : `${d >= 0 ? '+' : ''}${usd(d)} vs ${monthLabel(prevYm)}`)
  const tip = { formatter: v => usd(v), contentStyle: { fontSize: 12 } }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <MonthPicker ym={ym} setYm={setYm} closedYm={closedYm} />
        <p className="text-sm text-gray-600 pb-3">{`Figures for ${monthLabel(ym)} come from the Cash book and add up the same way as the CF Zimb statement.`}</p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <Tile label="Cash on hand" value={usd(cash.closing)} sub={`End of ${monthLabel(ym)}`} />
        <Tile label="Bank balance" value={usd(bank.closing)} sub={`End of ${monthLabel(ym)}`} />
        <Tile label="Received" value={usd(cur.receipts)} tone="teal" sub={prev ? deltaText(delta(cur.receipts, prev.receipts)) : 'First month'} />
        <Tile label="Spent" value={usd(cur.disposal)} tone="amber" sub={prev ? deltaText(delta(cur.disposal, prev.disposal)) : 'First month'} />
        <Tile label="Net cash flow" value={usd(cur.flow)} tone={cur.flow < 0 ? 'red' : 'navy'} sub={`Opening ${usd(cur.opening)} → closing ${usd(cur.closing)}`} />
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Money in and out by month" note="Bars: received and spent. Line: cash and bank at month end.">
          <div className="h-72" data-no-translate>
            <ResponsiveContainer>
              <ComposedChart data={flowData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="m" tick={{ fontSize: 12 }} />
                <YAxis tickFormatter={short} tick={{ fontSize: 12 }} width={60} />
                <Tooltip {...tip} />
                <Legend wrapperStyle={{ fontSize: 12 }} formatter={v => <span style={{ color: '#374151' }}>{v}</span>} />
                <Bar dataKey={tr('Received')} fill={C.teal} radius={[4, 4, 0, 0]} />
                <Bar dataKey={tr('Spent')} fill={C.amber} radius={[4, 4, 0, 0]} />
                <Line dataKey={tr('Closing balance')} stroke={C.navy} strokeWidth={2} dot={{ r: 4 }} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        <Panel title="Spending by group" note="CF Zimb groups, cash and bank together. Imprest is cash handed from one holder to another.">
          {groupsUsed.length ? (
            <div className="h-72" data-no-translate>
              <ResponsiveContainer>
                <BarChart data={spendData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="m" tick={{ fontSize: 12 }} />
                  <YAxis tickFormatter={short} tick={{ fontSize: 12 }} width={60} />
                  <Tooltip {...tip} />
                  <Legend wrapperStyle={{ fontSize: 12 }} formatter={v => <span style={{ color: '#374151' }}>{v}</span>} />
                  {groupsUsed.map((g, i) => <Bar key={g.code} dataKey={groupName(g.code)} stackId="s" fill={g.color}
                    radius={i === groupsUsed.length - 1 ? [4, 4, 0, 0] : 0} />)}
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : <p className="text-sm text-gray-600 py-8 text-center">No spending yet.</p>}
        </Panel>

        <Panel title={`Where the money went in ${monthLabel(ym)}`} note={`Top budget items. Operating costs are ${usd(opDisposal)} of ${usd(cur.disposal)} spent.`}>
          {topItems.length ? (
            <div style={{ height: Math.max(160, topItems.length * 34) }} data-no-translate>
              <ResponsiveContainer>
                <BarChart data={topItems} layout="vertical" margin={{ top: 4, right: 16, left: 8, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                  <XAxis type="number" tickFormatter={short} tick={{ fontSize: 12 }} />
                  <YAxis type="category" dataKey="name" width={170} tick={{ fontSize: 11 }} />
                  <Tooltip {...tip} />
                  <Bar dataKey="cash" name={tr('Cash')} stackId="a" fill={C.navy} />
                  <Bar dataKey="bank" name={tr('Bank')} stackId="a" fill={C.teal} radius={[0, 4, 4, 0]} />
                  <Legend wrapperStyle={{ fontSize: 12 }} formatter={v => <span style={{ color: '#374151' }}>{v}</span>} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : <p className="text-sm text-gray-600 py-8 text-center">{`Nothing spent in ${monthLabel(ym)}.`}</p>}
        </Panel>

        <Panel title="Cash held by each person" note={`Balance at the end of ${monthLabel(ym)}. Unassigned is cash received with no holder named.`}>
          {holderData.length ? (
            <div style={{ height: Math.max(160, holderData.length * 38) }} data-no-translate>
              <ResponsiveContainer>
                <BarChart data={holderData} layout="vertical" margin={{ top: 4, right: 24, left: 8, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                  <XAxis type="number" tickFormatter={short} tick={{ fontSize: 12 }} />
                  <YAxis type="category" dataKey="name" width={100} tick={{ fontSize: 12 }} />
                  <Tooltip {...tip} />
                  <ReferenceLine x={0} stroke={C.slate} />
                  <Bar dataKey="v" name={tr('Balance')} radius={[0, 4, 4, 0]}>
                    {holderData.map(h => <Cell key={h.name} fill={h.v < 0 ? C.red : C.navy} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : <p className="text-sm text-gray-600 py-8 text-center">No cash held.</p>}
        </Panel>
      </div>

      <Panel title={`Summary report – ${monthLabel(ym)}`} note="Short CF Zimb. Open Cash flow (CF Zimb) for every line.">
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Summary report table">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-gray-600 border-b">
              <th className="p-2">Line</th><th className="p-2 text-right">Cash</th><th className="p-2 text-right">Bank</th>
              <th className="p-2 text-right">Total</th><th className="p-2 text-right">Share of spending</th>
            </tr></thead>
            <tbody>
              <SummaryRow label="Opening balance" a={cash.opening} b={bank.opening} bold />
              <SummaryRow label={tree.label('1')} a={cash.receipts} b={bank.receipts} bold tone="teal" />
              {['2.1.1', '2.1.2.01', '2.1.2.02', '2.1.2.03', '2.2.1', '2.2.2', '2.2.3'].filter(c => tree.byCode[c]).map(c => (
                <SummaryRow key={c} label={tree.label(c)} indent a={cf.value(ym, 'cash', c)} b={cf.value(ym, 'bank', c)} share={pct(cf.value(ym, 'total', c), cur.disposal)} />
              ))}
              <SummaryRow label={tree.label('2')} a={cash.disposal} b={bank.disposal} bold tone="amber" share={cur.disposal ? 100 : null} />
              <SummaryRow label="Net cash flow" a={cash.flow} b={bank.flow} bold />
              <SummaryRow label="Closing balance" a={cash.closing} b={bank.closing} bold />
            </tbody>
          </table>
        </div>
        {cur.check !== 0 && <p className="mt-2 text-sm text-red-700">{`Check is ${usd(cur.check)}: opening + received − spent does not equal closing.`}</p>}
      </Panel>

      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Receipts for employee spending" note={`Cash spent by employees in ${monthLabel(ym)} and how much of it has a receipt.`}>
          {lines === null ? <LoadingRecords /> : spentTotal ? (
            <div className="space-y-2">
              <div className="h-3 rounded-full bg-amber-100 overflow-hidden">
                <div className="h-full bg-teal" style={{ width: `${pct(spentTotal - noReceiptTotal, spentTotal)}%` }} />
              </div>
              <p className="text-sm">{`With receipt: ${usd(r2(spentTotal - noReceiptTotal))} (${pct(spentTotal - noReceiptTotal, spentTotal)}%)`}</p>
              <p className="text-sm">{`No receipt: ${usd(noReceiptTotal)} on ${noReceipt.length} lines`}</p>
              <Link to="/finance/cashbook" className="text-sm font-semibold text-teal-700 underline inline-flex items-center min-h-[44px]">Open the Cash book</Link>
            </div>
          ) : <p className="text-sm text-gray-600">{`No employee spending in ${monthLabel(ym)}.`}</p>}
        </Panel>

        <Panel title="Largest payments" note={`The biggest single lines in ${monthLabel(ym)}.`}>
          {lines === null ? <LoadingRecords /> : biggest.length ? (
            <table className="w-full text-sm">
              <tbody>
                {biggest.map(l => (
                  <tr key={l.id} className="border-t">
                    <td className="p-1.5 whitespace-nowrap text-gray-600">{new Date(l.txn_date).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</td>
                    <td className="p-1.5"><span data-no-translate>{l.description}</span>
                      <span className="block text-xs text-gray-600">{`${tree.label(l.account_code)} · ${l.channel === 'bank' ? 'Bank' : (l.employee || 'Unassigned')}`}</span></td>
                    <td className="p-1.5 text-right font-semibold whitespace-nowrap">{usd(l.cash_out)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="text-sm text-gray-600">{`Nothing spent in ${monthLabel(ym)}.`}</p>}
        </Panel>
      </div>
    </div>
  )
}

function SummaryRow({ label, a, b, bold, indent, tone, share }) {
  const color = tone === 'teal' ? 'text-teal-700' : tone === 'amber' ? 'text-amber-700' : ''
  const cell = v => <td className={`p-2 text-right ${bold ? 'font-semibold' : ''} ${v < 0 ? 'text-red-700' : color}`}>{v ? usd(v) : '–'}</td>
  return (
    <tr className={`border-t ${bold ? 'bg-slate-50' : ''}`}>
      <td className={`p-2 ${bold ? 'font-bold' : ''} ${indent ? 'pl-6' : ''}`}>{label}</td>
      {cell(a)}{cell(b)}{cell(r2((a || 0) + (b || 0)))}
      <td className="p-2 text-right text-gray-600">{share === null || share === undefined ? '' : `${share}%`}</td>
    </tr>
  )
}
