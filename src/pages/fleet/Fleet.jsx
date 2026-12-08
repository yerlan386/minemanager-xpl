// Yellow fleet module: register, daily logs, pre-start, job cards, services, hire, fuel, reports.
import { useMemo, useState } from 'react'
import { NavLink, Routes, Route, Link } from 'react-router-dom'
import { differenceInDays, differenceInHours, format, parseISO } from 'date-fns'
import { useRows } from '../../hooks/useRows'
import { Badge } from '../../components/ui/Badge'
import { LoadingRecords } from '../../components/ui/States'
import { NotFound } from '../system/SystemPages'
import { MachineList, MachineDetail } from './Machines'
import { MachineLogs, HireHours, Prestart } from './MachineLogs'
import { JobCardList, JobCardDetail, Services, isOverdue } from './JobCards'
import { Hire, Fuel } from './HireFuel'
import { useFleetRole, statusColor, fmt, money, Table, PRIORITIES } from './common'

function SubTabs() {
  const { canWrite } = useFleetRole()
  const cls = ({ isActive }) => `px-3 py-1.5 text-sm font-semibold rounded-lg ${isActive ? 'bg-navy text-white' : 'bg-white text-gray-700 border'}`
  return (
    <div className="flex flex-wrap gap-2">
      <NavLink to="/operations/fleet" end className={cls}>Machines</NavLink>
      <NavLink to="/operations/fleet/logs" className={cls}>Daily logs</NavLink>
      {canWrite && <NavLink to="/operations/fleet/prestart" className={cls}>Pre-start</NavLink>}
      <NavLink to="/operations/fleet/jobs" className={cls}>Job cards</NavLink>
      <NavLink to="/operations/fleet/services" className={cls}>Services</NavLink>
      <NavLink to="/operations/fleet/hire-hours" className={cls}>Hire hours</NavLink>
      <NavLink to="/operations/fleet/hire" className={cls}>Hire and contractors</NavLink>
      <NavLink to="/operations/fleet/fuel" className={cls}>Fuel</NavLink>
      <NavLink to="/operations/fleet/reports" className={cls}>Reports</NavLink>
    </div>
  )
}

function FleetReports() {
  const eq = useRows('equipment', { order: 'id', ascending: true })
  const month = useRows('machine_month', { order: 'month' })
  const docs = useRows('equipment_documents', { order: 'expiry_date', ascending: true })
  const svc = useRows('service_due', { order: 'equipment_id', ascending: true })
  const jobs = useRows('job_cards', { order: 'created_at' })
  const logs = useRows('equipment_daily_log', { order: 'date' })
  const [m, setM] = useState(format(new Date(), 'yyyy-MM'))
  const tables = [eq, month, docs, svc, jobs, logs]
  const rows = (month.rows || []).filter(r => r.month.startsWith(m))
  const byCause = useMemo(() => {
    const r = {}
    for (const j of jobs.rows || []) { const k = `${j.equipment_id}|${j.cause || 'Not yet known'}`; r[k] = (r[k] || 0) + Number(j.total_cost || 0) }
    return Object.entries(r).map(([k, v]) => ({ machine: k.split('|')[0], cause: k.split('|')[1], cost: v })).filter(x => x.cost > 0).sort((a, b) => b.cost - a.cost)
  }, [jobs.rows])
  // downtime from job cards against downtime on the machine log for the same machine and day
  const mismatch = useMemo(() => {
    const out = []
    for (const j of jobs.rows || []) {
      if (!j.stopped_at || !j.back_at || j.downtime_hours == null) continue
      const day = j.stopped_at.slice(0, 10)
      if (j.back_at.slice(0, 10) !== day) continue
      const logged = (logs.rows || []).filter(l => l.equipment_id === j.equipment_id && l.date === day).reduce((s, l) => s + Number(l.downtime_hours || 0), 0)
      if (Math.abs(logged - Number(j.downtime_hours)) > 0.5) out.push({ id: j.id, number: j.number, machine: j.equipment_id, day, card: Number(j.downtime_hours), logged })
    }
    return out
  }, [jobs.rows, logs.rows])

  if (tables.some(t => t.rows === null)) return <LoadingRecords />
  const down = eq.rows.filter(x => ['Down', 'In workshop'].includes(x.status))
  const soon = svc.rows.filter(s => ['Overdue', 'Due soon'].includes(s.service_status))
  const overdue = jobs.rows.filter(isOverdue)
  const waiting = jobs.rows.filter(j => j.status === 'Waiting for parts')
  const expiring = docs.rows.filter(d => d.expiry_date && differenceInDays(parseISO(d.expiry_date), new Date()) <= 30)
  return (
    <div className="space-y-4">
      <section className="card space-y-2">
        <div className="flex items-center gap-2"><h3 className="font-bold text-navy flex-1">Cost per hour, fuel per hour, availability and use</h3>
          <label htmlFor="fr-m" className="text-sm">Month</label><input id="fr-m" type="month" className="form-input w-40" value={m} onChange={e => setM(e.target.value)} /></div>
        {rows.length === 0 ? <p className="text-sm text-gray-600">No machine records this month.</p> :
          <div className="overflow-x-auto"><table className="w-full text-sm"><thead className="text-left text-gray-600"><tr><th className="py-1">Machine</th><th className="text-right">Hours</th><th className="text-right">Fuel L</th><th className="text-right">L/h</th>
            <th className="text-right">Fuel $</th><th className="text-right">Parts and repairs $</th><th className="text-right">Hire $</th><th className="text-right">Cost/h</th><th className="text-right">Availability</th><th className="text-right">Use</th></tr></thead>
            <tbody>{rows.map(r => <tr key={r.equipment_id} className="border-t"><td className="py-1">{r.equipment_id}</td><td className="text-right">{fmt(r.hours_worked)}</td><td className="text-right">{fmt(r.fuel_litres)}</td>
              <td className="text-right">{fmt(r.fuel_per_hour, 2)}</td><td className="text-right">{money(r.fuel_cost)}</td><td className="text-right">{money(r.parts_repairs_cost)}</td><td className="text-right">{money(r.hire_cost)}</td>
              <td className="text-right font-semibold">{money(r.cost_per_hour)}</td><td className="text-right">{r.availability_pct ?? '—'}%</td><td className="text-right">{r.use_pct ?? '—'}%</td></tr>)}</tbody></table></div>}
        <p className="text-xs text-gray-600">Availability = (planned − downtime) ÷ planned hours. Use = hours worked ÷ hours available. Cost per hour = (fuel + parts + repairs + hire) ÷ hours worked.</p>
      </section>
      <section className="card space-y-1">
        <h3 className="font-bold text-navy">Machines down now</h3>
        {down.length === 0 ? <p className="text-sm text-green-700">All machines available.</p> : down.map(x => <p key={x.id} className="text-sm"><Link className="underline text-navy" to={`/operations/fleet/machine/${x.id}`}>{x.id}</Link> · {x.status}
          {x.down_since ? ` for ${differenceInHours(new Date(), parseISO(x.down_since))} h` : ''}{x.expected_back ? ` · expected back ${format(parseISO(x.expected_back), 'd MMM HH:mm')}` : ''}</p>)}
      </section>
      <section className="card space-y-1">
        <h3 className="font-bold text-navy">Services due in the next 14 days or overdue</h3>
        {soon.length === 0 ? <p className="text-sm text-green-700">None.</p> : soon.map(s => <p key={s.equipment_id} className="text-sm"><Badge color={statusColor(s.service_status)}>{s.service_status}</Badge> {s.equipment_id} · due {[s.due_meter != null && `${fmt(s.due_meter)} h`, s.due_date].filter(Boolean).join(' or ')}</p>)}
      </section>
      <section className="card space-y-1">
        <h3 className="font-bold text-navy">Overdue job cards by priority</h3>
        {overdue.length === 0 ? <p className="text-sm text-green-700">None.</p> : PRIORITIES.slice().reverse().map(p => {
          const list = overdue.filter(j => j.priority === p); if (!list.length) return null
          return <div key={p}><p className="text-sm font-semibold">{p} ({list.length})</p>{list.map(j => <p key={j.id} className="text-sm ml-3"><Link className="underline text-navy" to={`/operations/fleet/jobs/${j.id}`}>#{j.number}</Link> {j.equipment_id} · {j.fault} · open {differenceInDays(new Date(), parseISO(j.created_at))} days</p>)}</div>
        })}
      </section>
      <section className="card space-y-1">
        <h3 className="font-bold text-navy">Repair cost by machine and cause</h3>
        {byCause.length === 0 ? <p className="text-sm text-gray-600">No repair costs yet.</p> : <Table head={['Machine', 'Cause', { l: 'Cost', r: 1 }]}>{byCause.map(r => <tr key={r.machine + r.cause} className="border-t"><td className="p-2">{r.machine}</td><td className="p-2">{r.cause}</td><td className="p-2 text-right">{money(r.cost)}</td></tr>)}</Table>}
      </section>
      <section className="card space-y-1">
        <h3 className="font-bold text-navy">Waiting for parts</h3>
        {waiting.length === 0 ? <p className="text-sm text-gray-600">None.</p> : waiting.map(j => <p key={j.id} className="text-sm"><Link className="underline text-navy" to={`/operations/fleet/jobs/${j.id}`}>#{j.number}</Link> {j.equipment_id} · {j.fault}</p>)}
        <p className="text-xs text-gray-600">Linked purchase requests arrive with step 6 (stores and purchasing).</p>
      </section>
      <section className="card space-y-1">
        <h3 className="font-bold text-navy">Documents expiring in 30 days or expired</h3>
        {expiring.length === 0 ? <p className="text-sm text-green-700">None.</p> : expiring.map(d => <p key={d.id} className="text-sm">{d.equipment_id} · {d.kind} {d.number || ''} · {d.expiry_date}</p>)}
      </section>
      <section className="card space-y-1">
        <h3 className="font-bold text-navy">Downtime check: job cards against machine logs</h3>
        {mismatch.length === 0 ? <p className="text-sm text-green-700">Job card downtime matches the machine logs.</p> : mismatch.map(x => <p key={x.id} className="text-sm text-amber-800">#{x.number} {x.machine} on {x.day}: job card {fmt(x.card)} h, machine log {fmt(x.logged)} h</p>)}
      </section>
    </div>
  )
}

export default function Fleet() {
  return (
    <div className="space-y-4">
      <SubTabs />
      <Routes>
        <Route index element={<MachineList />} />
        <Route path="machine/:id" element={<MachineDetail />} />
        <Route path="logs" element={<MachineLogs />} />
        <Route path="prestart" element={<Prestart />} />
        <Route path="jobs" element={<JobCardList />} />
        <Route path="jobs/:id" element={<JobCardDetail />} />
        <Route path="services" element={<Services />} />
        <Route path="hire-hours" element={<HireHours />} />
        <Route path="hire" element={<Hire />} />
        <Route path="fuel" element={<Fuel />} />
        <Route path="reports" element={<FleetReports />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </div>
  )
}
