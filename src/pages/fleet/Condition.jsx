// Machine condition: status, meter, last pre-start, open job cards, service due and documents,
// with the pre-start, job card and service screens as sub-tabs.
import { NavLink, Routes, Route, Link } from 'react-router-dom'
import { differenceInDays, differenceInHours, parseISO } from 'date-fns'
import { useRows } from '../../hooks/useRows'
import { Badge } from '../../components/ui/Badge'
import { EmptyState } from '../../components/ui/EmptyState'
import { LoadingRecords } from '../../components/ui/States'
import { NotFound } from '../system/SystemPages'
import { Prestart } from './MachineLogs'
import { JobCardList, JobCardDetail, Services, isOverdue } from './JobCards'
import { useFleetRole, statusColor, fmt, Table } from './common'
import { showDate } from '../../lib/dates'

function SubTabs() {
  const { canWrite } = useFleetRole()
  const cls = ({ isActive }) => `px-3 py-1 text-xs font-semibold rounded-lg ${isActive ? 'bg-teal text-navy' : 'bg-white text-gray-700 border'}`
  return (
    <div className="flex flex-wrap gap-2">
      <NavLink to="/fleet/condition" end className={cls}>Overview</NavLink>
      {canWrite && <NavLink to="/fleet/condition/prestart" className={cls}>Pre-start</NavLink>}
      <NavLink to="/fleet/condition/jobs" className={cls}>Job cards</NavLink>
      <NavLink to="/fleet/condition/services" className={cls}>Services</NavLink>
    </div>
  )
}

function Overview() {
  const eq = useRows('equipment', { order: 'id', ascending: true })
  const pre = useRows('prestart_checks', { order: 'date' })
  const jobs = useRows('job_cards', { order: 'created_at' })
  const svc = useRows('service_due', { order: 'equipment_id', ascending: true })
  const docs = useRows('equipment_documents', { order: 'expiry_date', ascending: true })
  if ([eq, pre, jobs, svc, docs].some(t => t.rows === null)) return <LoadingRecords />
  if (!eq.rows.length) return <EmptyState title="No machines yet" description="Add machines on the Fleet tab." />
  const rows = eq.rows.map(m => {
    const p = pre.rows.find(x => x.equipment_id === m.id)
    const open = jobs.rows.filter(j => j.equipment_id === m.id && !['Done', 'Closed'].includes(j.status))
    const s = svc.rows.find(x => x.equipment_id === m.id)
    const d = docs.rows.filter(x => x.equipment_id === m.id && x.expiry_date && differenceInDays(parseISO(x.expiry_date), new Date()) <= 30)
    let level = 'green'
    if (['Down', 'In workshop'].includes(m.status) || p?.critical_fail || open.some(isOverdue) || s?.service_status === 'Overdue') level = 'red'
    else if (open.length || p?.failed_items?.length || s?.service_status === 'Due soon' || d.length) level = 'amber'
    return { m, p, open, s, d, level }
  })
  const count = l => rows.filter(r => r.level === l).length
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-3">
        <div className="card"><p className="text-sm text-gray-600">Good</p><p className="text-2xl font-bold text-green-700">{count('green')}</p></div>
        <div className="card"><p className="text-sm text-gray-600">Needs attention</p><p className="text-2xl font-bold text-amber-700">{count('amber')}</p></div>
        <div className="card"><p className="text-sm text-gray-600">Down or overdue</p><p className="text-2xl font-bold text-red-700">{count('red')}</p></div>
      </div>
      <Table exportName="fleet-condition" head={['Equipment ID', 'Type', 'Condition', 'Status', { l: 'Hour meter', r: 1 }, 'Last pre-start', 'Open job cards', 'Service', 'Documents']}>
        {rows.map(({ m, p, open, s, d, level }) => <tr key={m.id} className="border-t align-top">
          <td className="p-2"><Link className="underline text-navy font-semibold" to={`/fleet/machine/${m.id}`}>{m.id}</Link></td>
          <td className="p-2">{m.description || m.type}</td>
          <td className="p-2"><Badge color={level}>{level === 'green' ? 'Good' : level === 'amber' ? 'Needs attention' : 'Down or overdue'}</Badge></td>
          <td className="p-2"><Badge color={statusColor(m.status)}>{m.status}</Badge>
            {m.down_since && <span className="block text-xs text-gray-600">down {differenceInHours(new Date(), parseISO(m.down_since))} h</span>}</td>
          <td className="p-2 text-right">{fmt(m.current_meter)}</td>
          <td className="p-2 text-xs">{p ? <>{showDate(p.date)} · {p.failed_items?.length ? <span className={p.critical_fail ? 'text-red-700 font-semibold' : 'text-amber-800'}>failed: {p.failed_items.join(', ')}</span> : <span className="text-green-700">all OK</span>}</> : 'None yet'}</td>
          <td className="p-2 text-xs">{open.length ? open.map(j => <Link key={j.id} className="block underline text-navy" to={`/fleet/condition/jobs/${j.id}`}>#{j.number} {j.fault}</Link>) : '—'}</td>
          <td className="p-2 text-xs">{s ? <Badge color={statusColor(s.service_status)}>{s.service_status}</Badge> : '—'}</td>
          <td className="p-2 text-xs">{d.length ? d.map(x => <span key={x.id} className="block text-amber-800">{x.kind} {showDate(x.expiry_date)}</span>) : '—'}</td>
        </tr>)}
      </Table>
      <p className="text-xs text-gray-600">Down or overdue: machine down or in the workshop, a safety item failed on the last pre-start, a job card past its time, or a service overdue. Needs attention: open job cards, failed pre-start items, a service due within 14 days or a document expiring within 30 days.</p>
    </div>
  )
}

export default function Condition() {
  return (
    <div className="space-y-3">
      <SubTabs />
      <Routes>
        <Route index element={<Overview />} />
        <Route path="prestart" element={<Prestart />} />
        <Route path="jobs" element={<JobCardList />} />
        <Route path="jobs/:id" element={<JobCardDetail />} />
        <Route path="services" element={<Services />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </div>
  )
}
