import { useLang } from '../../i18n/LanguageContext'
// Phone menu (Earl, 17 Dec 2026): four main sections plus "More", which lists every other
// section the role can open, so nothing in the desktop sidebar is out of reach on a phone.
import { useState, useEffect } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { Banknote, Home, Users, Lock, GanttChart, Mountain, Truck, Waves, ShieldCheck, Menu, X, UserCog, History } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { can } from '../../lib/roles'

const NAV = [
  { to: '/',            icon: Home,        label: 'Dashboard' },
  { to: '/earthmoving', icon: Mountain,    label: 'Earthmoving', ruShort: 'Земработы', perm: ['earthmoving'] },
  { to: '/washing',     icon: Waves,       label: 'Washing',     perm: ['earthmoving'] },
  { to: '/fleet',       icon: Truck,       label: 'Yellow fleet', short: 'Fleet', perm: ['equipment'] },
  { to: '/finance',     icon: Banknote,    label: 'Finance',     perm: ['finance'] },
  { to: '/plan',        icon: GanttChart,  label: 'Start-up plan', short: 'Plan', perm: ['planning'] },
  { to: '/hr',          icon: Users,       label: 'HR',          perm: ['hr_full', 'onboard', 'training'] },
  { to: '/compliance/hse', icon: ShieldCheck, label: 'HSE',      perm: ['hse'] },
  { to: '/goldroom',    icon: Lock,        label: 'Gold Room',   perm: ['goldroom'] },
  { to: '/admin/users', icon: UserCog,     label: 'User management', perm: ['users'], more: true },
  { to: '/admin/audit', icon: History,     label: 'Audit history', perm: ['audit'], more: true },
]

const linkCls = active => `flex-1 flex flex-col items-center justify-center py-2 gap-0.5 transition-colors min-h-[56px] ${active ? 'text-navy' : 'text-gray-600 hover:text-gray-700'}`

export function BottomNav() {
  const { user } = useAuth()
  const { lang } = useLang()
  const { pathname } = useLocation()
  const [open, setOpen] = useState(false)
  useEffect(() => { setOpen(false) }, [pathname])

  const all = NAV.filter(n => !n.perm || n.perm.some(p => can(user, p)))
  const main = all.filter(n => !n.more)
  const fits = all.length <= 5
  const bar = fits ? all : main.slice(0, 4)
  const rest = fits ? [] : all.filter(n => !bar.includes(n))
  const isOn = to => (to === '/' ? pathname === '/' : pathname.startsWith(to))
  const moreActive = rest.some(n => isOn(n.to))

  return (
    <>
      {open && (
        <div className="fixed inset-0 z-30 lg:hidden" onClick={() => setOpen(false)}>
          <div className="absolute inset-0 bg-black/40" />
          <div className="absolute left-0 right-0 bg-white rounded-t-2xl shadow-2xl p-3" style={{ bottom: 'calc(56px + env(safe-area-inset-bottom, 0px))' }} onClick={e => e.stopPropagation()}
            role="dialog" aria-label="More sections">
            <p className="text-xs font-semibold text-gray-600 uppercase tracking-wide px-2 pb-2">More sections</p>
            <div className="grid grid-cols-3 gap-2">
              {rest.map(({ to, icon: Icon, label }) => (
                <NavLink key={to} to={to} className={`flex flex-col items-center gap-1 rounded-xl p-3 text-center text-xs font-semibold ${isOn(to) ? 'bg-teal/20 text-navy' : 'bg-slate text-navy'}`}>
                  <Icon size={22} />{label}
                </NavLink>))}
            </div>
          </div>
        </div>)}
      <nav className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 flex z-40 pb-safe lg:hidden">
        {bar.map(({ to, icon: Icon, label, short, ruShort }) => (
          <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => linkCls(isActive)}>
            {({ isActive }) => (
              <>
                <div className={`p-1.5 rounded-xl transition-colors ${isActive ? 'bg-teal/20' : ''}`}>
                  <Icon size={22} strokeWidth={isActive ? 2.5 : 2} />
                </div>
                {ruShort && lang === 'ru'
                  ? <span data-no-translate className="text-xs font-semibold whitespace-nowrap">{ruShort}</span>
                  : <span className="text-xs font-semibold whitespace-nowrap">{short || label}</span>}
              </>
            )}
          </NavLink>
        ))}
        {rest.length > 0 && (
          <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} className={linkCls(open || moreActive)}>
            <div className={`p-1.5 rounded-xl transition-colors ${open || moreActive ? 'bg-teal/20' : ''}`}>
              {open ? <X size={22} strokeWidth={2.5} /> : <Menu size={22} strokeWidth={moreActive ? 2.5 : 2} />}
            </div>
            <span className="text-xs font-semibold whitespace-nowrap">More</span>
          </button>)}
      </nav>
    </>
  )
}
