import { useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { Banknote, Home, Users, Lock, LogOut, UserCog, GanttChart, History, ShieldCheck, Mountain, Truck, Waves, Settings, ChevronDown } from 'lucide-react'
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

const ACCOUNT_KEY = 'mm_side_account_open'

// Smaller, quieter rows than the main tabs; the open page is marked with a light bar, not the teal fill.
const accountItem = ({ isActive }) =>
  `flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition-colors ${
    isActive ? 'bg-white/15 text-white' : 'text-white/60 hover:bg-white/10 hover:text-white'
  }`

export function Sidebar() {
  const { user, logout } = useAuth()
  const { pathname } = useLocation()
  // Folded by default; starts open only if you opened it last time or land on a page inside it.
  const [accountOpen, setAccountOpen] = useState(() => {
    if (pathname.startsWith('/admin')) return true
    try { return localStorage.getItem(ACCOUNT_KEY) === '1' } catch { return false }
  })
  const toggleAccount = () => {
    const next = !accountOpen
    setAccountOpen(next)
    try { localStorage.setItem(ACCOUNT_KEY, next ? '1' : '0') } catch { /* private mode */ }
  }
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

      {/* Account block: darker panel, folded by default so it does not look like the main tabs (Earl, 17 Dec 2026) */}
      <div className="bg-navy-dark border-t border-white/10 px-3 py-2">
        <button
          type="button"
          onClick={toggleAccount}
          aria-expanded={accountOpen}
          className="flex items-center gap-3 px-3 py-2.5 w-full rounded-lg text-xs font-semibold uppercase tracking-wide text-white/50 hover:text-white hover:bg-white/5 transition-colors"
        >
          <Settings size={16} />
          <span className="flex-1 text-left">Account</span>
          <ChevronDown size={16} className={`transition-transform ${accountOpen ? 'rotate-180' : ''}`} />
        </button>

        {accountOpen && (
          <div className="pb-1 pt-1 space-y-0.5">
            {can(user, 'users') && (
              <NavLink to="/admin/users" className={accountItem}>
                <UserCog size={18} />
                User Management
              </NavLink>
            )}
            {can(user, 'audit') && (
              <NavLink to="/admin/audit" className={accountItem}>
                <History size={18} />
                Audit history
              </NavLink>
            )}
            <button
              onClick={logout}
              className="flex items-center gap-3 px-3 py-2 w-full rounded-lg text-sm text-white/60 hover:bg-white/10 hover:text-white transition-colors"
            >
              <LogOut size={18} />
              Sign Out
            </button>
          </div>
        )}
      </div>
    </aside>
  )
}
