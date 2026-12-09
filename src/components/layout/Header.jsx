import { useState } from 'react'
import { Link } from 'react-router-dom'
import { LogOut, User, CloudUpload, KeyRound, UserCog, History, Mountain, Truck } from 'lucide-react'
import { can } from '../../lib/roles'
import { Logo, StatusBadge } from '../brand/Brand'
import { LanguageSwitch } from '../../i18n/LanguageContext'
import { useOnlineStatus } from '../../hooks/useOnlineStatus'
import { useAuth } from '../../context/AuthContext'
import { usePendingSync } from '../../hooks/usePendingSync'
import { supabase, DEMO_MODE, flushOutbox } from '../../lib/supabase'

export function Header() {
  const isOnline = useOnlineStatus()
  const { user, logout } = useAuth()
  const [menuOpen, setMenuOpen] = useState(false)
  const pending = usePendingSync()

  return (
    <header className="bg-navy text-white px-4 py-2 flex items-center justify-between gap-3 sticky top-0 z-30 shadow-lg pt-safe">
      {/* Logo only on phones; on desktop the sidebar carries it */}
      <Link to="/" className="lg:invisible shrink-0" aria-label="Dashboard">
        <Logo tone="onDark" size="sm" />
      </Link>

      <div className="flex items-center gap-2">
        <LanguageSwitch dark />
        <StatusBadge online={isOnline} />

        {!DEMO_MODE && pending > 0 && (
          <button onClick={() => flushOutbox(supabase)} title="Saved on this phone. Tap to send now."
            className="flex items-center gap-1 bg-amber-400/25 border border-amber-300/50 text-amber-100 text-xs font-semibold px-2.5 py-1 rounded-full min-h-[32px]">
            <CloudUpload size={12} /> Waiting to send: {pending}
          </button>
        )}

        <div className="relative">
          {/* Name shows here only on phones; desktop shows it once, in the sidebar */}
          <button onClick={() => setMenuOpen(p => !p)} aria-label="Account menu"
            className="flex items-center gap-2 bg-white/10 hover:bg-white/20 rounded-xl px-3 py-2 min-h-[40px] transition-colors">
            <User size={16} />
          </button>
          {menuOpen && (
            <div className="absolute right-0 top-full mt-2 bg-white text-gray-900 rounded-xl shadow-xl border border-gray-100 py-2 min-w-[220px] z-50"
              onMouseLeave={() => setMenuOpen(false)}>
              <div className="px-4 py-2 border-b border-gray-100">
                <p className="font-semibold text-navy text-sm">{user?.name}</p>
                <p className="text-xs text-gray-600">{user?.role}</p>
              </div>
              {can(user, 'earthmoving') && (
                <Link to="/earthmoving" onClick={() => setMenuOpen(false)}
                  className="w-full flex items-center gap-2 px-4 py-3 text-navy hover:bg-slate text-sm font-medium lg:hidden">
                  <Mountain size={16} /> Earthmoving
                </Link>
              )}
              {can(user, 'equipment') && (
                <Link to="/fleet" onClick={() => setMenuOpen(false)}
                  className="w-full flex items-center gap-2 px-4 py-3 text-navy hover:bg-slate text-sm font-medium lg:hidden">
                  <Truck size={16} /> Yellow fleet
                </Link>
              )}
              {can(user, 'users') && (
                <Link to="/admin/users" onClick={() => setMenuOpen(false)}
                  className="w-full flex items-center gap-2 px-4 py-3 text-navy hover:bg-slate text-sm font-medium lg:hidden">
                  <UserCog size={16} /> User management
                </Link>
              )}
              {can(user, 'audit') && (
                <Link to="/admin/audit" onClick={() => setMenuOpen(false)}
                  className="w-full flex items-center gap-2 px-4 py-3 text-navy hover:bg-slate text-sm font-medium lg:hidden">
                  <History size={16} /> Audit history
                </Link>
              )}
              <Link to="/account/password" onClick={() => setMenuOpen(false)}
                className="w-full flex items-center gap-2 px-4 py-3 text-navy hover:bg-slate text-sm font-medium">
                <KeyRound size={16} /> Change my password
              </Link>
              <button onClick={() => { setMenuOpen(false); logout() }}
                className="w-full flex items-center gap-2 px-4 py-3 text-red-700 hover:bg-red-50 text-sm font-medium">
                <LogOut size={16} /> Sign out
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  )
}
