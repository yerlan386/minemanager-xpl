// Earthmoving KPIs: topsoil (stripping) and gravel moved today, this week,
// this month and since the first entry, plus month pace and totals by block.
// Used at the top of the Earthmoving page and (compact) on the Dashboard.
import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { format, startOfWeek, startOfMonth, parseISO, differenceInCalendarDays } from 'date-fns'
import { Mountain } from 'lucide-react'
import { useRows } from '../../hooks/useRows'
import { m3 } from '../../lib/ops'

const n0 = v => Number(v || 0)
const iso = d => format(d, 'yyyy-MM-dd')

/** Totals for a list of earthmoving rows. */
function sum(rows) {
  const topsoil = rows.reduce((s, r) => s + n0(r.stripping_m3), 0)
  const gravel = rows.reduce((s, r) => s + n0(r.gravel_m3), 0)
  return { topsoil, gravel, total: topsoil + gravel, days: new Set(rows.filter(r => n0(r.stripping_m3) + n0(r.gravel_m3) > 0).map(r => r.date)).size }
}

/** All KPI numbers, worked out from the entries (pure, so it can be tested). */
export function earthmovingKpis(rows, now = new Date()) {
  const t = iso(now), wk = iso(startOfWeek(now, { weekStartsOn: 1 })), mo = iso(startOfMonth(now))
  const upTo = (rows || []).filter(r => r.date <= t)
  const month = sum(upTo.filter(r => r.date >= mo))
  const dates = upTo.map(r => r.date).sort()
  const byBlock = {}
  for (const r of upTo) {
    const k = r.section || '—'
    const b = (byBlock[k] ||= { name: k, topsoil: 0, gravel: 0, last: r.date })
    b.topsoil += n0(r.stripping_m3); b.gravel += n0(r.gravel_m3); if (r.date > b.last) b.last = r.date
  }
  const last = upTo.reduce((a, r) => (!a || r.date > a.date ? r : a), null)
  return {
    today: sum(upTo.filter(r => r.date === t)),
    week: sum(upTo.filter(r => r.date >= wk)),
    month,
    all: sum(upTo),
    first: dates[0] || null,
    last,
    // average per day worked this month, and per calendar day so far this month
    perWorkDay: month.days ? month.total / month.days : 0,
    monthDaysElapsed: differenceInCalendarDays(now, parseISO(mo)) + 1,
    ratio: month.gravel > 0 ? month.topsoil / month.gravel : null,
    blocks: Object.values(byBlock).sort((a, b) => (b.last > a.last ? 1 : b.last < a.last ? -1 : b.topsoil + b.gravel - a.topsoil - a.gravel)),
  }
}

function PeriodCard({ label, s, accent }) {
  return (
    <div className={`card border-l-4 ${accent ? 'border-teal' : 'border-navy/20'}`}>
      <p className="text-xs font-semibold text-gray-600 uppercase tracking-wide">{label}</p>
      <p className="text-2xl font-bold text-navy mt-1">{m3(s.total)}</p>
      <div className="mt-1 text-xs text-gray-700 space-y-0.5">
        <p className="flex justify-between gap-2"><span>Topsoil</span><strong>{m3(s.topsoil)}</strong></p>
        <p className="flex justify-between gap-2"><span>Gravel</span><strong>{m3(s.gravel)}</strong></p>
      </div>
    </div>
  )
}

function Stat({ label, value, sub }) {
  return (
    <div className="card">
      <p className="text-xs font-semibold text-gray-600 uppercase tracking-wide">{label}</p>
      <p className="text-xl font-bold text-navy mt-1">{value}</p>
      {sub && <p className="text-xs text-gray-600 mt-0.5">{sub}</p>}
    </div>
  )
}

/** Earthmoving page header KPIs. Pass the already-loaded rows. */
export function EarthmovingKpis({ rows }) {
  const k = useMemo(() => earthmovingKpis(rows), [rows])
  const maxBlock = Math.max(1, ...k.blocks.map(b => b.topsoil + b.gravel))
  return (
    <section className="space-y-3" aria-label="Earthmoving KPIs">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <PeriodCard label="Today" s={k.today} accent />
        <PeriodCard label="This week" s={k.week} />
        <PeriodCard label="This month" s={k.month} />
        <PeriodCard label="Since start" s={k.all} />
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="Average per working day (this month)" value={m3(k.perWorkDay)} />
        <Stat label="Days worked this month" value={<>{k.month.days} <span className="text-sm font-medium text-gray-600">of</span> {k.monthDaysElapsed}</>} />
        <Stat label="Strip ratio this month" value={k.ratio === null ? '—' : k.ratio.toFixed(2)} sub="topsoil ÷ gravel" />
        <Stat label="Last entry" value={k.last ? k.last.date : '—'} sub={k.last?.section} />
      </div>
      {k.blocks.length > 0 && (
        <div className="card">
          <h3 className="font-bold text-navy text-sm mb-2">Moved by block (since start)</h3>
          <ul className="space-y-2">
            {k.blocks.map(b => (
              <li key={b.name} className="text-sm">
                <div className="flex justify-between gap-2"><span className="font-semibold">{b.name}</span>
                  <span className="text-gray-700"><span>Topsoil</span> <strong>{m3(b.topsoil)}</strong> · <span>Gravel</span> <strong>{m3(b.gravel)}</strong></span></div>
                <div className="flex h-2 rounded-full bg-gray-100 mt-1 overflow-hidden" aria-hidden="true">
                  <div className="bg-navy" style={{ width: `${(b.topsoil / maxBlock) * 100}%` }} />
                  <div className="bg-alert" style={{ width: `${(b.gravel / maxBlock) * 100}%` }} />
                </div>
              </li>))}
          </ul>
          <p className="text-xs text-gray-600 mt-2"><span className="inline-block w-2 h-2 rounded-full bg-navy mr-1" />Topsoil <span className="inline-block w-2 h-2 rounded-full bg-alert ml-3 mr-1" />Gravel</p>
        </div>)}
    </section>
  )
}

/** Compact earthmoving card row for the Dashboard (loads its own rows). */
export function EarthmovingDashboardCards() {
  const list = useRows('earthmoving_entries', { order: 'date', select: 'date,section,stripping_m3,gravel_m3' })
  const k = useMemo(() => earthmovingKpis(list.rows || []), [list.rows])
  if (list.rows === null || list.err) return null
  return (
    <section aria-label="Earthmoving">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-sm font-bold text-gray-600 uppercase tracking-wide flex items-center gap-1.5"><Mountain size={16} /> Earthmoving</h2>
        <Link to="/earthmoving" className="text-sm font-semibold text-navy hover:underline">Open earthmoving</Link>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <PeriodCard label="Today" s={k.today} accent />
        <PeriodCard label="This week" s={k.week} />
        <PeriodCard label="This month" s={k.month} />
        <Stat label="Average per working day (this month)" value={m3(k.perWorkDay)}
          sub={k.last ? `Last entry ${k.last.date} · ${k.last.section}` : 'No entries yet'} />
      </div>
    </section>
  )
}
