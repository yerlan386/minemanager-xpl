import { NavLink } from 'react-router-dom'
import { Home, Pickaxe, Users, Wrench, ClipboardList, Lock } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { can } from '../../lib/roles'

const NAV = [
  { to: '/',            icon: Home,          label: 'Dashboard' },
  { to: '/shift',       icon: Pickaxe,       label: 'Shift',      perm: ['shift'] },
  { to: '/hr',          icon: Users,         label: 'HR',         perm: ['hr_full', 'hr_self', 'onboard'] },
  { to: '/operations',  icon: Wrench,        label: 'Operations', perm: ['operations'] },
  { to: '/compliance',  icon: ClipboardList, label: 'Compliance', perm: ['hse', 'regulatory', 'reports'] },
  // Gold Room only appears for roles that have it and lack one of the others (keeps 5 icons max).
  { to: '/goldroom',    icon: Lock,          label: 'Gold Room',  perm: ['goldroom'], fill: true }
]

export function BottomNav() {
  const { user } = useAuth()
  let items = NAV.filter(n => !n.perm || n.perm.some(p => can(user, p)))
  if (items.length > 5) items = items.filter(n => !n.fill)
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
              <div className={`p-1.5 rounded-xl transition-colors ${isActive ? 'bg-gold/20' : ''}`}>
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
