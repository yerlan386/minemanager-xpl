// The role's dashboard cards, computed on the server (dashboard_cards) from the
// same tables the lists show. Gold cards come back only for Manager, Finance and Goldroom.
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { opsRpc } from '../../lib/ops'

// Cards now shown by the Dashboard's own panels (earthmoving, washing, fleet, finance),
// or tied to hidden screens, are left out here so nothing appears twice.
const SHOWN_ELSEWHERE = new Set(['Gravel washed today', 'Stripping progress', 'Machines down', 'Fuel used today',
  'Field cash spent this month', 'Red alerts', 'Block progress (stripped)', 'Plant hours today', 'Stock below minimum', 'Inspections due',
  'Safe contents', 'Open incidents'])

const edge = { red: 'border-l-red-500', amber: 'border-l-alert' }

export function RoleCards() {
  const [cards, setCards] = useState(null)
  const [err, setErr] = useState('')
  useEffect(() => { opsRpc('dashboard_cards').then(c => setCards((c || []).filter(x => !SHOWN_ELSEWHERE.has(x.label)))).catch(e => { setCards([]); setErr(e.message) }) }, [])
  if (cards === null) return null
  if (err) return <p className="text-sm text-red-700">Dashboard cards could not load: {err}</p>
  if (!cards.length) return null
  return (
    <div>
      <h2 className="text-sm font-bold text-gray-700 uppercase tracking-wide mb-3">Other checks</h2>
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
        {cards.map(c => {
          const body = (
            <>
              <p className="text-xs font-semibold text-gray-600 uppercase tracking-wide">{c.label}</p>
              <p className="text-2xl font-bold text-navy font-display mt-1 break-words">{c.value}</p>
              {c.sub && <p className="text-xs text-gray-600 mt-0.5">{c.sub}</p>}
            </>
          )
          const cls = `card border-l-4 ${edge[c.level] || 'border-l-teal'} block hover:shadow-md transition-shadow`
          return c.link?.startsWith('/') ? <Link key={c.label} to={c.link} className={cls}>{body}</Link>
            : c.link ? <a key={c.label} href={c.link} className={cls}>{body}</a>
            : <div key={c.label} className={cls}>{body}</div>
        })}
      </div>
    </div>
  )
}
