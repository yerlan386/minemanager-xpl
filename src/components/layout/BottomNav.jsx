import { NavLink } from 'react-router-dom'
import { Banknote, Home, Pickaxe, Users, Wrench, ClipboardList, Lock, GanttChart, Mountain, Truck } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { can } from '../../lib/roles'

const NAV = [
  { to: '/',            icon: Home,          label: 'Dashboard' },
  { to: '/shift',       icon: Pickaxe,       label: 'Shift',      perm: ['shift'] },
  { to: '/hr',          icon: Users,         label: 'HR',         perm: ['hr_full', 'onboard', 'training'] },
  { to: '/operations',  icon: Wrench,        label: 'Operations', perm: ['operations', 'procurement_request'] },
  { to: '/compliance',  icon: ClipboardList, label: 'Compliance', perm: ['hse', 'regulatory', 'reports'] },
  { to: '/fleet',       icon: Truck,         label: 'Fleet',      perm: ['equipment'], fill: true },
  { to: '/earthmoving', icon: Mountain,      label: 'Earthmoving', perm: ['earthmoving'], fill: true },
  { to: '/finance',     icon: Banknote,      label: 'Finance',    perm: ['finance'], fill: true },
  // Gold Room only appears for roles that have it and lack one of the others (keeps 5 icons max).
  { to: '/goldroom',    icon: Lock,          label: 'Gold Room',  perm: ['goldroom'], fill: true },
  { to: '/plan',        icon: GanttChart,    label: 'Plan',       perm: ['planning'], fill: true }
]

export function BottomNav() {
  const { user } = useAuth()
  let items = NAV.filter(n => !n.perm || n.perm.some(p => can(user, p)))
  // Keep at most 5 icons: drop optional ones from the end (Plan stays reachable from the Dashboard).
  while (items.length > 5) {
    const i = items.map(n => !!n.fill).lastIndexOf(true)
    if (i < 0) break
    items = items.filter((_, k) => k !== i)
  }
  return (
    <nav className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 flex z-30 pb-safe lg:hidden">
      {items.map(({ to, icon: Icon, label }) => (
        <NavLink
          key={to}
          to={to}
          end={to === '/'}
          className={({ isActive }) =>
            `flex-1 flex flex-col items-center justify-center py-2 gap-0.5 transition-colors min-h-[56px] ${
              isActive ? 'text-navy' : 'text-gray-400 hover:text-gray-600'
            }`
          }
        >
          {({ isActive }) => (
            <>
              <div className={`p-1.5 rounded-xl transition-colors ${isActive ? 'bg-teal/20' : ''}`}>
                <Icon size={22} strokeWidth={isActive ? 2.5 : 2} />
              </div>
              <span className="text-[10px] font-semibold">{label}</span>
            </>
          )}
        </NavLink>
      ))}
    </nav>
  )
}
