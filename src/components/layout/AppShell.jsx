import { Outlet, useLocation } from 'react-router-dom'
import { Header } from './Header'
import { BottomNav } from './BottomNav'
import { Sidebar } from './Sidebar'

// Calendar-style screens (Start-up plan Gantt, roster month grid) use the full
// width of the window; everything else keeps a readable column.
const WIDE = ['/plan', '/hr/roster']

export function AppShell() {
  const { pathname } = useLocation()
  const wide = WIDE.some(p => pathname.startsWith(p))
  return (
    <div className="flex min-h-screen bg-slate">
      <Sidebar />
      <div className="flex-1 flex flex-col min-w-0">
        <Header />
        <main className="flex-1 overflow-y-auto pb-20 lg:pb-6">
          <div className={`${wide ? 'max-w-none' : 'max-w-4xl'} mx-auto px-4 lg:px-6 py-4`}>
            <Outlet />
          </div>
        </main>
        <BottomNav />
      </div>
    </div>
  )
}
