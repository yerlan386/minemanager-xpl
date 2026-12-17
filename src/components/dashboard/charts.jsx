// Dashboard chart kit (Dec 2026, "make the dashboards look more professional"):
// KPI cards with a trend badge and sparkline, a period switch, and small chart cards
// built on recharts. Colours are the brand hues stepped for charts (validated for
// colour-blind separation): blue, teal, amber, always in that order. Text stays in
// the normal text colours; every chart has a legend or a single series, and a hover tooltip.
import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { format, subDays, parseISO } from 'date-fns'
import { ResponsiveContainer, AreaChart, Area, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts'
import { TrendingUp, TrendingDown, Minus } from 'lucide-react'
import { useLang } from '../../i18n/LanguageContext'
import { opsSelect } from '../../lib/ops'

/** Chart series colours, fixed order: 1 blue, 2 teal, 3 amber. Grey is for context only. */
export const CH = { blue: '#2F6EA5', teal: '#159C89', amber: '#E08A00', purple: '#7C5CBF', grey: '#B8C2CC', grid: '#E5E9EE', ink: '#4B5563' }

export const n0 = v => Number(v || 0)
export const iso = d => format(d, 'yyyy-MM-dd')
export const num = (v, d = 1) => Number(v || 0).toLocaleString(undefined, { maximumFractionDigits: d })
export const usd0 = v => (v === null || v === undefined ? '—' : `${v < 0 ? '-' : ''}$${Math.round(Math.abs(Number(v))).toLocaleString()}`)

// Series names inside the SVG are not reached by the page translator, so they are looked up here.
const RU = {
  Topsoil: 'Вскрыша', Gravel: 'Пески', Washed: 'Промыто', 'Plant hours': 'Моточасы', Hours: 'Часы', Downtime: 'Простой',
  Received: 'Поступило', Spent: 'Израсходовано', 'Cash + bank': 'Касса + банк', Present: 'Присутствовали', Absent: 'Отсутствовали',
  Litres: 'Литры', Recovered: 'Извлечено', Expected: 'Ожидалось', 'Attendance rate': 'Явка', 'Washing rate': 'Скорость промывки', 'Running total': 'Нарастающий итог', Incident: 'Происшествие', 'Near-Miss': 'Опасная ситуация', 'Property Damage': 'Ущерб имуществу', Environmental: 'Экология',
}
export function useTr() {
  const { lang } = useLang()
  return s => (lang === 'ru' && RU[s]) || s
}

// ---------------------------------------------------------------------------
// Shared loading: the hero strip and the panels read the same tables, so one
// request per table and filter is shared while the Dashboard is open.
// ---------------------------------------------------------------------------
const DashCache = createContext(null)
export function DashDataProvider({ children }) {
  const ref = useRef(null)
  if (!ref.current) ref.current = new Map()
  return <DashCache.Provider value={ref.current}>{children}</DashCache.Provider>
}
/** Like useRows, but shared across the Dashboard. rows is null while loading. */
export function useDash(table, opts) {
  const cache = useContext(DashCache)
  const key = `${table}|${JSON.stringify(opts || {})}`
  const [state, setState] = useState({ rows: null, err: '' })
  useEffect(() => {
    let live = true
    let p = cache?.get(key)
    if (!p) { p = opsSelect(table, opts).then(rows => ({ rows, err: '' }), e => ({ rows: [], err: e.message })); cache?.set(key, p) }
    p.then(s => { if (live) setState(s) })
    return () => { live = false }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return state
}

// ---------------------------------------------------------------------------
// Period helpers
// ---------------------------------------------------------------------------
/** The last n calendar days up to today, oldest first. */
export function lastDays(n, now = new Date()) {
  return Array.from({ length: n }, (_, i) => iso(subDays(now, n - 1 - i)))
}
/** One row per day with the given keys summed: [{ date, d: '08.12', ...keys }]. */
export function daily(rows, keys, days, dateKey = 'date') {
  const by = Object.fromEntries(days.map(d => [d, { date: d, d: dayShort(d), ...Object.fromEntries(keys.map(k => [k, 0])) }]))
  for (const r of rows || []) { const b = by[String(r[dateKey] || '').slice(0, 10)]; if (b) for (const k of keys) b[k] += n0(r[k]) }
  return days.map(d => by[d])
}
/** Sum of a key over the last n days and the n days before, for a trend. */
export function windowPair(rows, key, n = 7, now = new Date(), dateKey = 'date') {
  const t = iso(now), a = iso(subDays(now, n - 1)), b = iso(subDays(now, 2 * n - 1)), bEnd = iso(subDays(now, n))
  let cur = 0, prev = 0
  for (const r of rows || []) {
    const d = String(r[dateKey] || '').slice(0, 10)
    if (d >= a && d <= t) cur += n0(r[key]); else if (d >= b && d <= bEnd) prev += n0(r[key])
  }
  return { cur, prev }
}
/** "Thu 17 Dec" in the chosen language (the RU switch patches toLocaleDateString). */
export const longDay = d => parseISO(d).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
/** "Dec 26" / "дек. 26" for month axes. */
export const monthShort = ym => { const d = parseISO(`${ym.slice(0, 7)}-01`); return `${d.toLocaleDateString(undefined, { month: 'short' })} ${d.getFullYear()}` }
/** "18 Nov" for chart axes, in the chosen language. */
export function dayShort(d) { return parseISO(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) }
/** Percent change, or null when there is nothing to compare with. */
export const pctChange = (cur, prev) => (prev > 0 ? ((cur - prev) / prev) * 100 : null)

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------
/** Period switch for every graph on the Dashboard. */
export const RANGES = [14, 30, 90]
export function RangeTabs({ value, onChange }) {
  return (
    <div role="group" aria-label="Graph period" className="inline-flex rounded-lg bg-white/10 p-0.5">
      {RANGES.map(r => (
        <button key={r} type="button" onClick={() => onChange(r)} aria-pressed={value === r}
          className={`px-3 min-h-[40px] sm:min-h-[30px] text-xs font-semibold rounded-md transition-colors ${value === r ? 'bg-teal text-navy' : 'text-white/80 hover:text-white'}`}>
          <span>{`${r} days`}</span>
        </button>))}
    </div>
  )
}

/** ▲ 12% / ▼ 8% against the previous period. up = good unless lowerIsBetter. */
export function TrendBadge({ pct, lowerIsBetter = false, label = 'vs previous 7 days' }) {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return <p className="text-xs text-gray-600">{'No earlier period to compare'}</p>
  const flat = Math.abs(pct) < 0.5
  const good = flat ? null : (pct > 0) !== lowerIsBetter
  const Icon = flat ? Minus : pct > 0 ? TrendingUp : TrendingDown
  const tone = flat ? 'bg-gray-100 text-gray-700' : good ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'
  return (
    <p className="flex items-center gap-1.5 text-xs text-gray-600 flex-wrap">
      <span className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-semibold ${tone}`} data-no-translate>
        <Icon size={12} aria-hidden="true" />{`${pct > 0 ? '+' : ''}${Math.round(pct)}%`}
      </span>
      <span>{label}</span>
    </p>
  )
}

/** Small area line with no axes, for a KPI card. */
export function Spark({ data, k, color = CH.blue }) {
  if (!data?.length || !data.some(r => n0(r[k]) !== 0)) return <div className="h-10" />
  const id = `sp-${k}-${color.slice(1)}`
  return (
    <div className="h-10 -mx-1" aria-hidden="true" data-no-translate>
      <ResponsiveContainer>
        <AreaChart data={data} margin={{ top: 2, right: 2, left: 2, bottom: 0 }}>
          <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={color} stopOpacity={0.35} /><stop offset="100%" stopColor={color} stopOpacity={0.02} /></linearGradient></defs>
          <Area type="monotone" dataKey={k} stroke={color} strokeWidth={2} fill={`url(#${id})`} isAnimationActive={false} dot={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}

/** Headline KPI card: label, big number, trend badge, sparkline. */
export function KpiCard({ icon: Icon, label, value, sub, trend, spark, color = CH.blue, children }) {
  return (
    <div className="card p-3 sm:p-4 flex flex-col gap-1 min-w-0">
      <div className="flex items-center gap-2 min-w-0">
        {Icon && <span className="grid place-items-center w-7 h-7 rounded-lg shrink-0" style={{ background: `${color}1A`, color }}><Icon size={16} /></span>}
        <p className="text-xs font-semibold text-gray-600 uppercase tracking-wide leading-tight line-clamp-2">{label}</p>
      </div>
      <p className="text-2xl font-bold text-navy font-display leading-tight break-words">{value}</p>
      {sub && <p className="text-xs text-gray-600 leading-snug">{sub}</p>}
      {trend}
      {children}
      {spark && <div className="mt-auto pt-1"><Spark {...spark} color={color} /></div>}
    </div>
  )
}

/** A legend in page text, so it is translated and never colour-only (name + swatch). */
export function Legend({ series }) {
  if (!series || series.length < 2) return null
  return (
    <p className="text-xs text-gray-600 flex flex-wrap gap-x-3 gap-y-1">{series.map(s => (
      <span key={s.key} className="inline-flex items-center"><span className="inline-block w-2.5 h-2.5 rounded-sm mr-1.5" style={{ background: s.color }} aria-hidden="true" />{s.name}</span>))}</p>
  )
}

/** Chart block: a title, a legend and the chart (or a quiet empty note). */
export function ChartBlock({ title, series, empty, emptyText,  height = 'h-40', children, right }) {
  return (
    <div className="min-w-0">
      <div className="flex items-start justify-between gap-2 mb-1.5 flex-wrap">
        <p className="text-xs font-semibold text-gray-700">{title}</p>
        {right || <Legend series={series} />}
      </div>
      {empty ? <p className="text-xs text-gray-600 py-8 text-center bg-slate rounded-lg">{emptyText || 'No entries in this period.'}</p>
        : <div className={height} data-no-translate>{children}</div>}
    </div>
  )
}

const tickStyle = { fontSize: 10, fill: CH.ink }
const tipStyle = { fontSize: 12, borderRadius: 8, border: '1px solid #E5E9EE', boxShadow: '0 4px 12px rgba(10,46,79,.08)' }

/** Daily (stacked) bars. data rows carry d (label) and the series keys. */
export function TrendBars({ data, series, unit, title, height }) {
  const tr = useTr()
  const empty = !data.some(r => series.some(s => n0(r[s.key]) > 0))
  return (
    <ChartBlock title={title} series={series} empty={empty} height={height}>
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 6, right: 4, left: 0, bottom: 0 }} barCategoryGap={data.length > 40 ? 1 : '18%'}>
          <CartesianGrid stroke={CH.grid} vertical={false} />
          <XAxis dataKey="d" tick={tickStyle} interval="preserveStartEnd" minTickGap={18} tickLine={false} axisLine={{ stroke: CH.grid }} />
          <YAxis tick={tickStyle} width={44} tickLine={false} axisLine={false} allowDecimals={false} tickFormatter={v => num(v, 0)} />
          <Tooltip cursor={{ fill: 'rgba(10,46,79,.06)' }} contentStyle={tipStyle} formatter={(v, name) => [`${num(v)} ${unit}`, name]}
            labelFormatter={(l, p) => (p?.[0]?.payload?.date ? longDay(p[0].payload.date) : l)} />
          {series.map((s, i) => <Bar key={s.key} dataKey={s.key} name={tr(s.name)} stackId="a" fill={s.color} stroke="#fff" strokeWidth={series.length > 1 ? 1 : 0}
            radius={i === series.length - 1 ? [4, 4, 0, 0] : 0} isAnimationActive={false} />)}
        </BarChart>
      </ResponsiveContainer>
    </ChartBlock>
  )
}

/** Running total over the period, as a filled line (one series). */
export function CumulativeArea({ data, k, unit, title, color = CH.blue, height = 'h-32' }) {
  const tr = useTr()
  let run = 0
  const rows = data.map(r => ({ ...r, run: (run += n0(r[k])) }))
  return (
    <ChartBlock title={title} empty={run <= 0} height={height}>
      <ResponsiveContainer>
        <AreaChart data={rows} margin={{ top: 6, right: 4, left: 0, bottom: 0 }}>
          <defs><linearGradient id={`cum-${k}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={color} stopOpacity={0.3} /><stop offset="100%" stopColor={color} stopOpacity={0.02} /></linearGradient></defs>
          <CartesianGrid stroke={CH.grid} vertical={false} />
          <XAxis dataKey="d" tick={tickStyle} interval="preserveStartEnd" minTickGap={18} tickLine={false} axisLine={{ stroke: CH.grid }} />
          <YAxis tick={tickStyle} width={44} tickLine={false} axisLine={false} tickFormatter={v => num(v, 0)} />
          <Tooltip contentStyle={tipStyle} formatter={v => [`${num(v)} ${unit}`, tr('Running total')]}
            labelFormatter={(l, p) => (p?.[0]?.payload?.date ? longDay(p[0].payload.date) : l)} />
          <Area type="monotone" dataKey="run" stroke={color} strokeWidth={2} fill={`url(#cum-${k})`} isAnimationActive={false} dot={false} />
        </AreaChart>
      </ResponsiveContainer>
    </ChartBlock>
  )
}

/** Monthly grouped bars, e.g. received vs spent. rows: [{ m: 'Oct', ...keys }]. */
export function MonthBars({ data, series, title, money = true, height = 'h-44', stacked = false, emptyText }) {
  const tr = useTr()
  const empty = !data.some(r => series.some(s => n0(r[s.key]) !== 0))
  return (
    <ChartBlock title={title} series={series} empty={empty} height={height} emptyText={emptyText}>
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 6, right: 4, left: 0, bottom: 0 }} barGap={2} barCategoryGap="22%">
          <CartesianGrid stroke={CH.grid} vertical={false} />
          <XAxis dataKey="m" tick={tickStyle} tickLine={false} axisLine={{ stroke: CH.grid }} />
          <YAxis tick={tickStyle} width={52} tickLine={false} axisLine={false} allowDecimals={money} tickFormatter={v => (money ? compactUsd(v) : num(v, 0))} />
          <Tooltip cursor={{ fill: 'rgba(10,46,79,.06)' }} contentStyle={tipStyle} formatter={(v, name) => [money ? usd0(v) : num(v), name]} />
          {series.map((s, i) => <Bar key={s.key} dataKey={s.key} name={tr(s.name)} fill={s.color} stackId={stacked ? 'a' : undefined} stroke={stacked ? '#fff' : undefined}
            radius={!stacked || i === series.length - 1 ? [4, 4, 0, 0] : 0} isAnimationActive={false} />)}
        </BarChart>
      </ResponsiveContainer>
    </ChartBlock>
  )
}
export const compactUsd = v => {
  const a = Math.abs(v), s = v < 0 ? '-' : ''
  return a >= 1e6 ? `${s}$${num(a / 1e6, 1)}M` : a >= 1e3 ? `${s}$${num(a / 1e3, 0)}k` : `${s}$${num(a, 0)}`
}

/** Ranked horizontal bars in plain HTML (names stay translatable, values are labelled). */
export function RankBars({ title, items, fmt = v => num(v), color = CH.blue, emptyText = 'Nothing logged in this period.' }) {
  const max = Math.max(1, ...items.map(i => i.v))
  return (
    <div className="min-w-0">
      <p className="text-xs font-semibold text-gray-700 mb-1.5">{title}</p>
      {!items.length ? <p className="text-xs text-gray-600 py-6 text-center bg-slate rounded-lg">{emptyText}</p> : (
        <ul className="space-y-1.5">
          {items.map(i => (
            <li key={i.key || i.name} className="text-sm" title={i.title}>
              <div className="flex justify-between gap-2"><span className="truncate" data-no-translate={i.raw ? true : undefined}>{i.name}</span><strong className="shrink-0 text-navy">{fmt(i.v)}</strong></div>
              <div className="h-2 rounded-full bg-gray-100 overflow-hidden mt-0.5" aria-hidden="true"><div className="h-full rounded-full" style={{ width: `${Math.max(2, (i.v / max) * 100)}%`, background: i.color || color }} /></div>
            </li>))}
        </ul>)}
    </div>
  )
}

/** A ring gauge for a percentage (availability, attendance). Status colour + the number in text. */
export function Ring({ pct, size = 64, label }) {
  const p = pct === null || pct === undefined ? null : Math.max(0, Math.min(100, pct))
  const r = (size - 8) / 2, c = 2 * Math.PI * r
  const color = p === null ? CH.grey : p >= 85 ? '#16A34A' : p >= 65 ? CH.amber : '#DC2626'
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="img" aria-label={`${label || ''} ${p === null ? '—' : `${Math.round(p)}%`}`}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={CH.grid} strokeWidth={7} />
        {p !== null && <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={7} strokeLinecap="round" strokeDasharray={`${(p / 100) * c} ${c}`} />}
      </svg>
      <span className="absolute inset-0 grid place-items-center text-sm font-bold text-navy" data-no-translate>{p === null ? '—' : `${Math.round(p)}%`}</span>
    </div>
  )
}

