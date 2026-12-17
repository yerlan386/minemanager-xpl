import { NavLink } from 'react-router-dom'
import { Banknote, Home, Users, Lock, LogOut, UserCog, GanttChart, History, ShieldCheck, Mountain, Truck, Waves } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { can } from '../../lib/roles'
import { Logo } from '../brand/Brand'

const NAV = [
  { to: '/',           icon: Home,          label: 'Dashboard' },
  { to: '/plan',       icon: GanttChart,    label: 'Start-up plan', perm: ['planning'] },
  // Shift, Operations and Compliance hidden from the menu (Earl, 12 Dec 2026). Their pages and
  // routes still work (/shift, /operations, /compliance); restore the lines below to show them again:
  // { to: '/shift',      icon: Pickaxe,       label: 'Shift',      perm: ['shift'] },
  // { to: '/operations', icon: Wrench,        label: 'Operations', perm: ['operations', 'procurement_request'] },
  // { to: '/compliance', icon: ClipboardList, label: 'Compliance', perm: ['hse', 'regulatory'] },
  { to: '/hr',         icon: Users,         label: 'HR',         perm: ['hr_full', 'onboard', 'training'] },
  { to: '/earthmoving', icon: Mountain,     label: 'Earthmoving', perm: ['earthmoving'] },
  { to: '/washing',    icon: Waves,         label: 'Washing',    perm: ['earthmoving'] },
  { to: '/fleet',      icon: Truck,         label: 'Yellow fleet', perm: ['equipment'] },
  { to: '/finance',    icon: Banknote,      label: 'Finance',    perm: ['finance'] },
  // Reports hidden for now (Earl, 2026-12-10); HSE takes its place.
  { to: '/compliance/hse', icon: ShieldCheck, label: 'HSE', perm: ['hse'] }
]

export function Sidebar() {
  const { user, logout } = useAuth()
  const goldAccess = can(user, 'goldroom')

  return (
    <aside className="hidden lg:flex flex-col w-64 bg-navy text-white h-screen sticky top-0 shrink-0">
      <div className="px-5 py-5 border-b border-white/10">
        <Logo tone="onDark" size="md" />
        <div className="text-white/60 text-xs font-medium mt-2">Celestium Corporate Ltd · Njeni</div>
      </div>

      <div className="px-3 py-3 border-b border-white/10">
        <div className="bg-white/10 rounded-xl px-3 py-2.5">
          <p className="font-semibold text-sm">{user?.name}</p>
          <p className="text-white/70 text-xs">{user?.role}</p>
        </div>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        {NAV.filter(n => !n.perm || n.perm.some(p => can(user, p))).map(({ to, icon: Icon, label }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            className={({ isActive }) =>
              `flex items-center gap-3 px-3 py-3 rounded-xl text-sm font-medium transition-colors ${
                isActive ? 'bg-teal text-navy' : 'text-white/70 hover:bg-white/10 hover:text-white'
              }`
            }
          >
            <Icon size={20} />
            {label}
          </NavLink>
        ))}

        {goldAccess && (
          <NavLink
            to="/goldroom"
            className={({ isActive }) =>
              `flex items-center gap-3 px-3 py-3 rounded-xl text-sm font-medium transition-colors ${
                isActive ? 'bg-teal text-navy' : 'text-teal-light hover:bg-teal/10 hover:text-white'
              }`
            }
          >
            <Lock size={20} />
            Gold Room
          </NavLink>
        )}
      </nav>

      <div className="px-3 py-4 border-t border-white/10 space-y-1">
        {can(user, 'users') && (
          <NavLink to="/admin/users"
            className={({ isActive }) =>
              `flex items-center gap-3 px-3 py-3 rounded-xl text-sm font-medium transition-colors ${
                isActive ? 'bg-teal text-navy' : 'text-white/70 hover:bg-white/10 hover:text-white'
              }`
            }>
            <UserCog size={20} />
            User Management
          </NavLink>
        )}
        {can(user, 'audit') && (
          <NavLink to="/admin/audit"
            className={({ isActive }) =>
              `flex items-center gap-3 px-3 py-3 rounded-xl text-sm font-medium transition-colors ${
                isActive ? 'bg-teal text-navy' : 'text-white/70 hover:bg-white/10 hover:text-white'
              }`
            }>
            <History size={20} />
            Audit history
          </NavLink>
        )}
        <button
          onClick={logout}
          className="flex items-center gap-3 px-3 py-3 w-full rounded-xl text-sm font-medium text-white/60 hover:bg-white/10 hover:text-white transition-colors"
        >
          <LogOut size={20} />
          Sign Out
        </button>
      </div>
    </aside>
  )
}
