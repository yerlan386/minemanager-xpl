// Open alerts from the server (alerts_now): red first, each with owner, due date
// and a link to the screen. Closing an alert needs a reason (close_alert).
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { format, parseISO } from 'date-fns'
import { AlertOctagon, AlertTriangle, X } from 'lucide-react'
import { opsRpc } from '../../lib/ops'

// Areas whose screens are hidden from the menu (Shift log, Field cash, Stores): their
// alerts stay in the database but are left off the Dashboard. Old fleet links go to /fleet.
const HIDDEN_AREAS = new Set(['Shift', 'Field cash', 'Stores'])
const LINKS = { '/operations/fleet': '/fleet', '/finance/field': '/finance' }
const FIRST = 3

export function AlertsPanel({ extra = [] }) {
  const [rows, setRows] = useState(null)
  const [err, setErr] = useState('')
  const [closing, setClosing] = useState(null)
  const [reason, setReason] = useState('')
  const [showAll, setShowAll] = useState(false)
  const load = useCallback(() => opsRpc('alerts_now').then(r => { setRows(r || []); setErr('') }).catch(e => { setRows([]); setErr(e.message) }), [])
  useEffect(() => { load() }, [load])

  async function close(key) {
    setErr('')
    try { await opsRpc('close_alert', { p_key: key, p_reason: reason }); setClosing(null); setReason(''); load() }
    catch (e) { setErr(e.message) }
  }
  const all = [...extra.map(a => ({ ...a, local: true })), ...(rows || [])]
    .filter(a => !HIDDEN_AREAS.has(a.area)).map(a => ({ ...a, link: LINKS[a.link] || a.link }))
  if (rows === null) return null
  if (!all.length) return <div id="alerts" className="card text-sm text-gray-600">No open alerts.</div>
  const reds = all.filter(a => a.level === 'red').length
  const list = showAll ? all : all.slice(0, FIRST)
  return (
    <div id="alerts" className="space-y-2">
      <h2 className="text-sm font-bold text-gray-600 uppercase tracking-wide">Alerts · {reds} red, {all.length - reds} amber</h2>
      {err && <p className="text-sm text-red-700">{err}</p>}
      {list.map(a => {
        const red = a.level === 'red'
        const Icon = red ? AlertOctagon : AlertTriangle
        return (
          <div key={a.key} className={`px-3 py-2 rounded-xl border ${red ? 'bg-red-50 border-red-200' : 'bg-amber-50 border-amber-200'}`}>
            <div className="flex items-start gap-2">
              <Icon size={16} className={`${red ? 'text-red-500' : 'text-alert-dark'} mt-0.5 shrink-0`} />
              <div className="flex-1 min-w-0">
                <p className={`text-sm font-medium ${red ? 'text-red-800' : 'text-amber-900'}`}>{a.message}</p>
                <p className="text-xs text-gray-600">{a.area}{a.owner ? ` · owner ${a.owner}` : ''}{a.due ? ` · due ${format(parseISO(a.due), 'd MMM')}` : ''}</p>
              </div>
              {a.link && <Link to={a.link} className="inline-flex items-center justify-center min-h-[44px] min-w-[52px] -my-2 px-2 text-sm font-semibold text-navy underline shrink-0">Open</Link>}
              {!a.local && <button aria-label="Dismiss alert" title="Close with a reason" onClick={() => { setClosing(closing === a.key ? null : a.key); setReason('') }}
                className="inline-flex items-center justify-center w-11 h-11 -my-2 -mr-2 ml-1 rounded-full text-gray-600 hover:text-navy hover:bg-white/60 shrink-0"><X size={18} /></button>}
            </div>
            {closing === a.key && (
              <div className="flex gap-2 mt-2">
                <input className="form-input py-1.5 text-sm flex-1" autoFocus placeholder="Reason for closing (required)" value={reason} onChange={e => setReason(e.target.value)} />
                <button className="btn-outline text-sm py-1.5 min-h-0" onClick={() => close(a.key)}>Close alert</button>
              </div>
            )}
          </div>
        )
      })}
      {all.length > FIRST && <button className="text-sm font-semibold text-navy underline" onClick={() => setShowAll(s => !s)}>{showAll ? 'Show fewer' : `Show all ${all.length}`}</button>}
    </div>
  )
}
