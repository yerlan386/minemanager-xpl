// From / To filter with quick period buttons, used by every log so they all behave the same.
import { periods } from '../../lib/dates'

export function PeriodFilter({ id = 'pf', from, to, setFrom, setTo, allowAll = false, children }) {
  const list = periods()
  const pick = p => { setFrom(p.from); setTo(p.to) }
  return (
    <div className="card space-y-3">
      <div className="flex gap-2 overflow-x-auto scrollbar-hide -mx-4 px-4 sm:mx-0 sm:px-0 sm:flex-wrap" role="group" aria-label="Quick dates">
        {list.map(p => {
          const on = from === p.from && to === p.to
          return (
            <button key={p.key} type="button" onClick={() => pick(p)} aria-pressed={on}
              className={`shrink-0 whitespace-nowrap px-3 min-h-[44px] sm:min-h-[32px] rounded-full text-sm sm:text-xs font-semibold border transition-colors ${on ? 'bg-navy text-white border-navy' : 'bg-white text-navy border-navy/20 hover:border-navy'}`}>
              {p.label}
            </button>)
        })}
        {allowAll && (
          <button type="button" onClick={() => { setFrom(''); setTo('') }} aria-pressed={!from && !to}
            className={`shrink-0 whitespace-nowrap px-3 min-h-[44px] sm:min-h-[32px] rounded-full text-sm sm:text-xs font-semibold border ${!from && !to ? 'bg-navy text-white border-navy' : 'bg-white text-navy border-navy/20 hover:border-navy'}`}>All dates</button>)}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 items-end">
        <div><label htmlFor={`${id}-from`} className="form-label">From</label><input id={`${id}-from`} type="date" className="form-input" value={from} max={to || undefined} onChange={e => setFrom(e.target.value)} /></div>
        <div><label htmlFor={`${id}-to`} className="form-label">To</label><input id={`${id}-to`} type="date" className="form-input" value={to} min={from || undefined} onChange={e => setTo(e.target.value)} /></div>
        {children}
      </div>
    </div>
  )
}
