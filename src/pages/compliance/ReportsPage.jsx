// Reports: daily report (yesterday by default), weekly or any date range summary,
// and the monthly close pack. Numbers come from the server; gold appears only
// when the server returns it (Manager, Finance, Goldroom). Each report downloads
// as PDF or spreadsheet (CSV) with an on-screen confirmation.
import { useEffect, useState } from 'react'
import { format, subDays, startOfMonth, endOfMonth, parseISO } from 'date-fns'
import { Download, FileText, CheckCircle2 } from 'lucide-react'
import { opsRpc, opsSelect } from '../../lib/ops'
import { useAuth } from '../../context/AuthContext'
import { generateSectionsPdf } from '../../lib/pdfExport'
import { downloadCsv, usd } from '../finance/common'
import { Input } from '../../components/ui/FormField'
import { LoadingRecords } from '../../components/ui/States'
import { ErrorBox, Table } from '../fleet/common'

const ymd = d => format(d, 'yyyy-MM-dd')
const n1 = v => (v === null || v === undefined ? '—' : Number(v).toLocaleString(undefined, { maximumFractionDigits: 1 }))
const KINDS = [{ k: 'daily', l: 'Daily report' }, { k: 'period', l: 'Weekly / date range' }, { k: 'month', l: 'Monthly close pack' }]

function Rows({ rows }) {
  return <div className="card p-0 divide-y">{rows.map(([k, v]) => <div key={k} className="flex justify-between gap-3 px-3 py-2 text-sm"><span className="text-gray-600">{k}</span><span className="font-semibold text-navy text-right">{v}</span></div>)}</div>
}

// turn a report into PDF sections and CSV rows (one place, so both match the screen)
function dailySections(r) {
  const s = [{ heading: 'Production', rows: [
    ['Gravel washed', `${n1(r.washed_m3)} m³${r.target_m3 ? ` of ${n1(r.target_m3)} m³ target (${Math.round(100 * r.washed_m3 / r.target_m3)}%)` : ' (no target set)'}`],
    ['Overburden stripped', `${n1(r.stripped_m3)} m³`],
    ['Plant hours', `${n1(r.plant_hours)} h`],
    ['Main stop reason', r.main_stop ? `${r.main_stop.reason || 'other'} (${n1(r.main_stop.hours)} h)` : 'None recorded'],
    ['Shift logs closed', `${r.logs.closed} of ${r.logs.total}`]] },
  { heading: 'Machines and fuel', rows: [
    ['Machines down', r.machines_down.length ? r.machines_down.map(m => `${m.id} (${m.type})${m.back ? `, back ${m.back}` : ''}`).join('; ') : 'None'],
    ['Fuel used', `${n1(r.fuel_used_l)} L`], ['Tank balance', `${n1(r.tank_l)} L`]] },
  { heading: 'People', rows: [['Crew on site', `${r.crew_on_site} of ${r.crew_rostered} rostered`], ['In camp', String(r.in_camp)]] }]
  if ('cash_spent' in r) s.push({ heading: 'Field cash', rows: [['Spent', usd(r.cash_spent)], ['Balance (all floats)', usd(r.cash_balance)]] })
  s.push({ heading: 'Safety', head: ['Type', 'Severity', 'Location', 'Status', 'What happened'],
    body: r.safety.length ? r.safety.map(i => [i.type, i.severity || '', i.location || '', i.status, i.description || '']) : [['No incidents recorded', '', '', '', '']] })
  s.push({ heading: `Open alerts and decisions needed (${r.alerts.length})`, head: ['Level', 'Area', 'Alert', 'Owner', 'Due'],
    body: r.alerts.length ? r.alerts.map(a => [a.level, a.area, a.message, a.owner || '', a.due || '']) : [['', '', 'No open alerts', '', '']] })
  if (r.gold) s.push({ heading: 'Gold (restricted)', rows: [
    ['Clean-ups', r.gold.cleanups.length ? r.gold.cleanups.map(c => `${n1(c.cleaned_g)} g (expected ${n1(c.expected_g)} g, variance ${n1(c.variance_pct)}%) ${c.status}`).join('; ') : 'None'],
    ['In safe', `${n1(r.gold.safe_g)} g`], ['In transit / with buyer', `${n1(r.gold.in_transit_g)} g`]] })
  return s
}
function periodSections(r) {
  const s = [{ heading: 'By day', head: ['Date', 'Washed m³', 'Stripped m³', 'Plant h'], body: r.days.map(d => [d.date, n1(d.washed_m3), n1(d.stripped_m3), n1(d.plant_hours)]) },
    { heading: 'Totals', rows: [
      ['Gravel washed', `${n1(r.days.reduce((t, d) => t + Number(d.washed_m3), 0))} m³`],
      ['Overburden stripped', `${n1(r.days.reduce((t, d) => t + Number(d.stripped_m3), 0))} m³`],
      ['Plant hours', `${n1(r.days.reduce((t, d) => t + Number(d.plant_hours), 0))} h`],
      ['Machine downtime', `${n1(r.machine_downtime_h)} h`], ['Fuel used', `${n1(r.fuel_used_l)} L`],
      ['Incidents', String(r.incidents)], ['Shift logs not closed', String(r.unclosed_logs)]] },
    { heading: 'Plant downtime by reason', head: ['Reason', 'Hours'], body: r.downtime.length ? r.downtime.map(d => [d.reason, n1(d.hours)]) : [['None recorded', '']] }]
  if (r.costs) s.push({ heading: 'Costs by category', head: ['Category', 'Amount'], body: r.costs.length ? r.costs.map(c => [c.category, usd(c.amount)]) : [['No costs', '']] })
  if ('gold_cleaned_g' in r) s.push({ heading: 'Gold (restricted)', rows: [['Cleaned gold', `${n1(r.gold_cleaned_g)} g`]] })
  return s
}
const sectionsToCsv = sections => sections.flatMap(s => s.rows ? s.rows.map(([k, v]) => ({ section: s.heading, item: k, value: v }))
  : s.body.map(b => ({ section: s.heading, item: b[0], value: b.slice(1).filter(Boolean).join(' | ') })))

function Section({ s }) {
  return (
    <div className="space-y-1.5">
      <h3 className="text-sm font-bold text-navy">{s.heading}</h3>
      {s.rows ? <Rows rows={s.rows} /> : <Table head={s.head}>{s.body.map((b, i) => <tr key={i} className="border-t">{b.map((c, j) => <td key={j} className="p-2">{c}</td>)}</tr>)}</Table>}
    </div>
  )
}

export default function ReportsPage() {
  const { user } = useAuth()
  const [kind, setKind] = useState('daily')
  const [day, setDay] = useState(ymd(subDays(new Date(), 1)))
  const [from, setFrom] = useState(ymd(subDays(new Date(), 7)))
  const [to, setTo] = useState(ymd(subDays(new Date(), 1)))
  const [month, setMonth] = useState(format(subDays(startOfMonth(new Date()), 1), 'yyyy-MM'))
  const [rep, setRep] = useState(null)
  const [err, setErr] = useState('')
  const [saved, setSaved] = useState('')

  useEffect(() => {
    setRep(null); setErr(''); setSaved('')
    const run = async () => {
      if (kind === 'daily') {
        const r = await opsRpc('daily_report', { p_date: day })
        return { title: 'Daily report', subtitle: format(parseISO(day), 'EEEE d MMMM yyyy'), restricted: !!r.gold, sections: dailySections(r), file: `daily-report-${day}` }
      }
      if (kind === 'period') {
        if (to < from) throw new Error('The end date must be on or after the start date.')
        const r = await opsRpc('period_summary', { p_from: from, p_to: to })
        return { title: 'Summary', subtitle: `${from} to ${to}`, restricted: 'gold_cleaned_g' in r, sections: periodSections(r), file: `summary-${from}-to-${to}` }
      }
      const m0 = `${month}-01`, m1 = ymd(endOfMonth(parseISO(m0)))
      const r = await opsRpc('period_summary', { p_from: m0, p_to: m1 })
      const sections = periodSections(r)
      if (['Manager', 'Finance'].includes(user?.role)) {
        const [f] = (await opsRpc('finance_month_summary', { p_month: m0 })) || []
        if (f) sections.unshift({ heading: 'Month result', rows: [
          ['Operating costs', usd(f.operating_costs)], ['Set-up costs', usd(f.setup_costs)], ['Field cash', usd(f.field_cash)],
          ['Cost per m³ washed', f.cost_per_m3 == null ? '—' : usd(f.cost_per_m3)],
          ...(f.gold_sold_g != null ? [['Gold sold', `${n1(f.gold_sold_g)} g`], ['Gold income', usd(f.gold_income)], ['Cost per gram', f.cost_per_gram == null ? '—' : usd(f.cost_per_gram)]] : [])] })
        const close = await opsSelect('finance_month_close', { match: { month: m0 }, order: 'month' }).catch(() => [])
        sections.push({ heading: 'Month close', rows: [['Status', close?.[0] ? `Closed by ${close[0].closed_by || '—'}` : 'Not closed yet (Finance → Month result)']] })
      }
      if (r.gold_cleaned_g !== undefined) {
        const rec = await opsSelect('gold_reconciliations', { match: { month: m0 }, order: 'month' }).catch(() => [])
        const g = rec?.[0]
        sections.push({ heading: 'Gold reconciliation (restricted)', rows: g ? [['Opening', `${n1(g.opening_g)} g`], ['Recovered', `${n1(g.recovered_g)} g`], ['Sold', `${n1(g.sold_g)} g`],
          ['Closing', `${n1(g.closing_g)} g`], ['Difference', `${n1(g.difference_g)} g`], ['Status', g.status]] : [['Status', 'Not started for this month (Gold Room → Reconciliation)']] })
      }
      return { title: 'Monthly close pack', subtitle: format(parseISO(m0), 'MMMM yyyy'), restricted: r.gold_cleaned_g !== undefined, sections, file: `month-pack-${month}` }
    }
    run().then(setRep).catch(e => setErr(e.message))
  }, [kind, day, from, to, month, user?.role])

  function pdf() {
    const f = generateSectionsPdf({ title: rep.title + (rep.restricted ? ' (restricted: includes gold)' : ''), subtitle: rep.subtitle, sections: rep.sections, filename: `${rep.file}.pdf`, generatedBy: user?.name })
    setSaved(`PDF downloaded: ${f}`)
  }
  function csv() { downloadCsv(`${rep.file}.csv`, sectionsToCsv(rep.sections)); setSaved(`Spreadsheet downloaded: ${rep.file}.csv`) }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {KINDS.map(k => <button key={k.k} onClick={() => setKind(k.k)} className={`px-3 py-1.5 text-sm font-semibold rounded-lg ${kind === k.k ? 'bg-navy text-white' : 'bg-white border'}`}>{k.l}</button>)}
      </div>
      <div className="flex flex-wrap items-end gap-3">
        {kind === 'daily' && <Input label="Day" type="date" value={day} max={ymd(new Date())} onChange={e => setDay(e.target.value)} />}
        {kind === 'period' && <><Input label="From" type="date" value={from} onChange={e => setFrom(e.target.value)} /><Input label="To" type="date" value={to} onChange={e => setTo(e.target.value)} /></>}
        {kind === 'month' && <Input label="Month" type="month" value={month} onChange={e => setMonth(e.target.value)} />}
        <span className="flex-1" />
        {rep && <><button className="btn-primary text-sm gap-1.5" onClick={pdf}><FileText size={16} /> Download PDF</button>
          <button className="btn-outline text-sm gap-1.5" onClick={csv}><Download size={16} /> Spreadsheet (CSV)</button></>}
      </div>
      {saved && <div className="flex items-center gap-2 bg-green-50 border border-green-200 rounded-xl px-3 py-2 text-sm text-green-800 font-medium"><CheckCircle2 size={16} /> {saved}</div>}
      <ErrorBox>{err}</ErrorBox>
      {!rep && !err && <LoadingRecords />}
      {rep && (
        <div className="space-y-4">
          <div>
            <h2 className="text-lg font-bold text-navy">{rep.title} · {rep.subtitle}</h2>
            <p className="text-xs text-gray-600">{rep.restricted ? 'Restricted version: includes gold. Share only with the Manager, Finance and Goldroom.' : 'Normal version: no gold figures.'}
              {kind === 'daily' && ' Built from that day’s logs; unclosed logs are counted above.'}</p>
          </div>
          {rep.sections.map(s => <Section key={s.heading} s={s} />)}
        </div>
      )}
    </div>
  )
}
