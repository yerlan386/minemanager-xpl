// Headline KPI strip at the top of the Dashboard: up to six cards for the role, each
// with the key number, a trend against the period before and a 30-day sparkline.
// Reads the same tables as the panels below (shared through useDash, so no extra requests).
import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { format, parseISO, startOfMonth, subMonths, differenceInCalendarDays } from 'date-fns'
import { Mountain, Waves, Clock, Gauge, Wallet, Users, Lock, ShieldCheck } from 'lucide-react'
import { useLang } from '../../i18n/LanguageContext'
import { m3 } from '../../lib/ops'
import { can, seesGold } from '../../lib/roles'
import { useClosedMonth } from '../../pages/finance/period'
import { buildTree, monthLabel } from '../../pages/finance/cashbook'
import { showDate } from '../../lib/dates'
import { financeMonths } from './Sections'
import { CH, n0, iso, num, usd0, lastDays, daily, windowPair, pctChange, useDash, KpiCard, TrendBadge, Ring } from './charts'

const days30 = () => lastDays(30)
// Nothing logged ever: one plain line with a link instead of a zero and a flat graph.
function NothingYet({ icon, label, to, action }) {
  return <KpiCard icon={icon} label={label} color={CH.ink} value={<span className="text-base font-semibold text-gray-700">Nothing logged yet</span>}
    sub={<Link to={to} className="font-semibold text-navy underline inline-flex items-center min-h-[44px] -my-3">{action}</Link>} />
}

function MovedCard() {
  const { rows } = useDash('earthmoving_entries', { order: 'date', select: 'date,section,stripping_m3,gravel_m3' })
  const v = useMemo(() => {
    const r = (rows || []).map(x => ({ date: x.date, total: n0(x.stripping_m3) + n0(x.gravel_m3) }))
    return { ...windowPair(r, 'total'), spark: daily(r, ['total'], days30()) }
  }, [rows])
  if (rows === null) return null
  if (!rows.length) return <NothingYet icon={Mountain} label="Moved · last 7 days" to="/earthmoving?new=1" action="Log earthmoving" />
  return <KpiCard icon={Mountain} label="Moved · last 7 days" value={m3(v.cur)} color={CH.blue}
    trend={<TrendBadge pct={pctChange(v.cur, v.prev)} />} spark={{ data: v.spark, k: 'total' }} />
}

function WashedCard() {
  const { rows } = useDash('washing_entries', { order: 'date', select: 'date,plant_hours,washed_m3' })
  const v = useMemo(() => ({ ...windowPair(rows, 'washed_m3'), h: windowPair(rows, 'plant_hours').cur, spark: daily(rows, ['washed_m3'], days30()) }), [rows])
  if (rows === null) return null
  if (!rows.length) return <NothingYet icon={Waves} label="Washed · last 7 days" to="/washing?new=1" action="Log washing" />
  return <KpiCard icon={Waves} label="Washed · last 7 days" value={m3(v.cur)} color={CH.teal}
    sub={v.h > 0 ? `${num(v.cur / v.h)} m³ per plant hour` : null}
    trend={<TrendBadge pct={pctChange(v.cur, v.prev)} />} spark={{ data: v.spark, k: 'washed_m3' }} />
}

function HoursCard() {
  const { rows } = useDash('equipment_daily_log', { order: 'date' })
  const v = useMemo(() => ({ ...windowPair(rows, 'hours_worked'), dt: windowPair(rows, 'downtime_hours').cur, spark: daily(rows, ['hours_worked'], days30()) }), [rows])
  if (rows === null) return null
  if (!rows.length) return <NothingYet icon={Clock} label="Machine hours · last 7 days" to="/fleet/hours?new=1" action="Log machine hours" />
  return <KpiCard icon={Clock} label="Machine hours · last 7 days" value={`${num(v.cur)} h`} color={CH.blue}
    sub={v.dt > 0 ? `Downtime ${num(v.dt)} h` : null}
    trend={<TrendBadge pct={pctChange(v.cur, v.prev)} />} spark={{ data: v.spark, k: 'hours_worked' }} />
}

function AvailabilityCard() {
  const { rows } = useDash('equipment', { order: 'id', ascending: true })
  if (rows === null) return null
  const onSite = rows.filter(m => m.status !== 'Off site')
  const down = onSite.filter(m => m.status === 'Down' || m.status === 'In workshop')
  const pct = onSite.length ? ((onSite.length - down.length) / onSite.length) * 100 : null
  if (!onSite.length) return <NothingYet icon={Gauge} label="Fleet availability" to="/fleet" action="Add machines" />
  return (
    <KpiCard icon={Gauge} label="Fleet availability" color={CH.teal}
      value={<span className="flex items-center gap-3"><Ring pct={pct} size={52} label="Fleet availability" /><span className="text-base font-semibold text-gray-700">{`${onSite.length - down.length} of ${onSite.length} machines ready`}</span></span>}
      sub={down.length ? `Machines down: ${down.map(m => m.id).join(', ')}` : 'No machines down'} />
  )
}

function CashCard() {
  const { lang } = useLang()
  const accounts = useDash('fin_accounts', { order: 'sort', ascending: true })
  const totals = useDash('fin_month_totals', { order: 'period', ascending: true })
  const ym = useClosedMonth()
  const tree = useMemo(() => buildTree(accounts.rows || [], lang), [accounts.rows, lang])
  const fm = useMemo(() => (totals.rows && accounts.rows ? financeMonths(tree, totals.rows, ym) : { months: [] }), [tree, totals.rows, accounts.rows, ym])
  if (accounts.rows === null || totals.rows === null || accounts.err || totals.err || !fm.months.length) return null
  const m = fm.months, cur = m[m.length - 1], prev = m[m.length - 2]
  return <KpiCard icon={Wallet} label="Cash + bank today" value={usd0(cur.closing)} color={CH.blue}
    sub={`Spent so far in ${monthLabel(cur.ym)}: ${usd0(cur.disposal)}`}
    trend={prev ? <TrendBadge pct={pctChange(cur.closing, prev.closing)} label={`compared with the end of ${monthLabel(prev.ym)}`} /> : null}
    spark={{ data: m, k: 'closing' }} />
}

function AttendanceCard() {
  const att = useDash('attendance', { order: 'date', select: 'date,employee_id,status,hours,overtime_hours' })
  const v = useMemo(() => {
    const rows = att.rows || []
    const last = rows.reduce((a, r) => (r.date > a ? r.date : a), '')
    if (!last) return null
    const ym = last.slice(0, 7), pym = format(subMonths(parseISO(`${ym}-01`), 1), 'yyyy-MM')
    const rate = list => (list.length ? (list.filter(r => r.status !== 'Absent').length / list.length) * 100 : null)
    const m = rows.filter(r => r.date.startsWith(ym)), p = rows.filter(r => r.date.startsWith(pym))
    const byDay = {}
    for (const r of m) { const b = (byDay[r.date] ||= { date: r.date, n: 0, p: 0 }); b.n += 1; if (r.status !== 'Absent') b.p += 1 }
    return { ym, rate: rate(m), prev: rate(p), people: new Set(m.map(r => r.employee_id)).size,
      spark: Object.values(byDay).sort((a, b) => (a.date < b.date ? -1 : 1)).map(b => ({ rate: (b.p / b.n) * 100 })) }
  }, [att.rows])
  if (att.rows === null || att.err) return null
  if (!v) return <KpiCard icon={Users} label="Attendance rate" value="—" color={CH.teal} sub="No attendance yet" />
  return <KpiCard icon={Users} label={`Attendance · ${monthLabel(v.ym)}`} value={`${Math.round(v.rate)}%`} color={CH.teal}
    sub={`${v.people} people on the roster`}
    trend={v.prev !== null ? <TrendBadge pct={v.rate - v.prev} label="points vs month before" /> : null}
    spark={{ data: v.spark, k: 'rate' }} />
}

function GoldCards() {
  const items = useDash('gold_items', { order: 'created_at', select: 'status,weight_g' })
  const cleanups = useDash('goldroom_cleanups', { order: 'date', select: 'date,expected_gold_g,cleaned_gold_g,status' })
  if (items.rows === null || cleanups.rows === null || items.err) return null
  const safe = items.rows.filter(i => i.status === 'In safe')
  const mo = iso(startOfMonth(new Date()))
  const pmo = iso(startOfMonth(subMonths(new Date(), 1)))
  const rec = cleanups.rows.filter(c => c.date >= mo).reduce((s, c) => s + n0(c.cleaned_gold_g), 0)
  const prev = cleanups.rows.filter(c => c.date >= pmo && c.date < mo).reduce((s, c) => s + n0(c.cleaned_gold_g), 0)
  return (
    <>
      <KpiCard icon={Lock} label="Gold in safe" value={`${num(safe.reduce((s, i) => s + n0(i.weight_g), 0), 2)} g`} color={CH.amber} sub={`Sealed items in safe: ${safe.length}`} />
      <KpiCard icon={Lock} label="Gold recovered this month" value={`${num(rec, 2)} g`} color={CH.amber}
        trend={<TrendBadge pct={pctChange(rec, prev)} label="vs last month" />} />
    </>
  )
}

function SafetyCard() {
  const inc = useDash('incidents', { order: 'date', select: 'date,type,severity,status' })
  if (inc.rows === null || inc.err) return null
  const t = iso(new Date())
  const last = inc.rows.filter(r => r.date <= t).reduce((a, r) => (r.date > a ? r.date : a), '')
  const open = inc.rows.filter(r => r.status === 'Open').length
  return <KpiCard icon={ShieldCheck} label="Days since last incident" value={last ? num(differenceInCalendarDays(new Date(), parseISO(last)), 0) : '—'} color={CH.teal}
    sub={last ? `Last incident ${showDate(last)} · open ${open}` : 'No incidents recorded'} />
}

/** Which headline cards this role sees, so the panels below do not repeat them. */
export function stripKeys(user) {
  const keys = []
  if (can(user, 'earthmoving')) keys.push('moved', 'washed')
  if (can(user, 'equipment')) keys.push('hours', 'avail')
  if (can(user, 'finance')) keys.push('cash')
  if (can(user, 'hr_full')) keys.push('att')
  if (seesGold(user) && !can(user, 'finance')) keys.push('gold')
  if (can(user, 'hse') && keys.length < 6) keys.push('safety')
  return new Set(keys.slice(0, 6))
}
const CARDS = { moved: MovedCard, washed: WashedCard, hours: HoursCard, avail: AvailabilityCard, cash: CashCard, att: AttendanceCard, gold: GoldCards, safety: SafetyCard }

export function HeadlineKpis({ user }) {
  const cards = [...stripKeys(user)].map(k => { const C = CARDS[k]; return <C key={k} /> })
  if (!cards.length) return null
  return (
    <section aria-label="Key figures" className="grid grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6 gap-3">
      {cards.slice(0, 6)}
    </section>
  )
}
