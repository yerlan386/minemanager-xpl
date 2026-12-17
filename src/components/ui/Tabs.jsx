// One tab style for every module: a single row that scrolls sideways on phones
// (a fade at the right edge shows there is more). 44 px tall on phones for fingers.
import { NavLink } from 'react-router-dom'

export const tabCls = active => `shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 px-4 min-h-[44px] sm:min-h-[38px] rounded-xl text-sm font-semibold transition-colors ${
  active ? 'bg-navy text-white' : 'bg-white text-gray-700 border border-gray-200 hover:bg-gray-50'}`

export function TabBar({ label, children }) {
  return (
    <nav aria-label={label} className="relative -mx-4 lg:mx-0">
      <div className="flex gap-2 overflow-x-auto scrollbar-hide px-4 lg:px-0 pb-1">{children}</div>
      <div aria-hidden="true" className="pointer-events-none absolute right-0 top-0 bottom-1 w-8 bg-gradient-to-l from-slate to-transparent lg:hidden" />
    </nav>
  )
}

export function TabLink({ to, end, active, children }) {
  return <NavLink to={to} end={end} className={({ isActive }) => tabCls(active ?? isActive)}>{children}</NavLink>
}

export function TabButton({ active, onClick, children }) {
  return <button type="button" onClick={onClick} aria-pressed={active} className={tabCls(active)}>{children}</button>
}
