// One date style for lists and tiles (Earl, 17 Dec 2026): "Tue 8 Dec", with the year only when
// it is not this year. The RU switch turns the day and month names into Russian.
import { format, parseISO, isValid, startOfWeek, startOfMonth, endOfMonth, subMonths, subDays } from 'date-fns'

const iso = d => format(d, 'yyyy-MM-dd')

/** "2026-12-08" -> "Tue 8 Dec" (or "Tue 8 Dec 2025" for another year). Anything else is returned as is. */
export function showDate(v, { weekday = true } = {}) {
  if (!v) return '—'
  const d = typeof v === 'string' ? parseISO(v.slice(0, 10)) : v
  if (!isValid(d)) return String(v)
  const sameYear = d.getFullYear() === new Date().getFullYear()
  return format(d, `${weekday ? 'EEE ' : ''}d MMM${sameYear ? '' : ' yyyy'}`)
}

/** Quick periods for the From / To filters on every log. */
export function periods(now = new Date()) {
  const t = iso(now)
  const lm = subMonths(now, 1)
  return [
    { key: 'today', label: 'Today', from: t, to: t },
    { key: 'week', label: 'This week', from: iso(startOfWeek(now, { weekStartsOn: 1 })), to: t },
    { key: 'month', label: 'This month', from: iso(startOfMonth(now)), to: t },
    { key: 'last', label: 'Last month', from: iso(startOfMonth(lm)), to: iso(endOfMonth(lm)) },
    { key: '30', label: 'Last 30 days', from: iso(subDays(now, 29)), to: t },
  ]
}

/** The same default range on every log: the last 30 days. */
export const defaultFrom = () => iso(subDays(new Date(), 29))
