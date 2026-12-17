// Month field with two quick buttons: this month (still being entered) and the last closed month.
// Every Finance page uses it, so the month in view is always named the same way.
import { format, parseISO } from 'date-fns'
import { Input } from '../../components/ui/FormField'

export const thisYm = () => format(new Date(), 'yyyy-MM')
const label = ym => format(parseISO(`${ym}-01`), 'MMM yyyy')

export function MonthPicker({ ym, setYm, closedYm }) {
  const now = thisYm()
  const chip = (v, text) => (
    <button key={text} type="button" onClick={() => setYm(v)} aria-pressed={ym === v}
      className={`px-3 min-h-[44px] sm:min-h-[36px] rounded-full text-sm font-semibold border whitespace-nowrap ${ym === v ? 'bg-navy text-white border-navy' : 'bg-white text-navy border-navy/20 hover:border-navy'}`}>{text}</button>)
  return (
    <div className="flex flex-wrap items-end gap-2">
      <Input label="Month" type="month" value={ym} onChange={e => e.target.value && setYm(e.target.value)} />
      <div className="flex flex-wrap gap-2 pb-0.5" role="group" aria-label="Quick months">
        {chip(now, 'This month')}
        {closedYm && closedYm !== now && chip(closedYm, `Last closed: ${label(closedYm)}`)}
      </div>
    </div>
  )
}
