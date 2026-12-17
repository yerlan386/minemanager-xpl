// Camp: rooms and bed allocations, the nightly head count with meals, camp
// maintenance tasks, and the monthly camp cost per person per day.
// Server rules: no more people in a room than beds, one bed per person, a
// difference between beds allocated and people counted needs a reason, a task
// is closed only with a note of what was done.
import { useEffect, useState } from 'react'
import { format, startOfMonth } from 'date-fns'
import { Plus } from 'lucide-react'
import { useRows } from '../../hooks/useRows'
import { opsInsert, opsUpdate, opsRpc } from '../../lib/ops'
import { Input, Select, NumberInput } from '../../components/ui/FormField'
import { Badge } from '../../components/ui/Badge'
import { EmptyState } from '../../components/ui/EmptyState'
import { LoadingRecords, LoadError, SuccessBanner } from '../../components/ui/States'
import { ErrorBox, Table } from '../fleet/common'
import { useMoneyRole, usd } from '../finance/common'
import { monthLabel } from './PayInputs'
import { DateText } from '../../components/ui/DateText'

const today = () => format(new Date(), 'yyyy-MM-dd')

export default function Camp() {
  const { isManager, isFinance, user } = useMoneyRole()
  const canEdit = isManager || user?.role === 'HR'
  const rooms = useRows('camp_rooms', { order: 'name', ascending: true })
  const allocs = useRows('camp_allocations', { order: 'from_date' })
  const nights = useRows('camp_nights', { order: 'date' })
  const tasks = useRows('camp_tasks', { order: 'created_at' })
  const emps = useRows('staff_directory', { order: 'name', ascending: true, select: 'id,name,status' })
  const [err, setErr] = useState(''); const [ok, setOk] = useState('')
  const [room, setRoom] = useState(null); const [alloc, setAlloc] = useState(null)
  const [night, setNight] = useState(null); const [task, setTask] = useState(null); const [done, setDone] = useState({})
  const [month, setMonth] = useState(format(startOfMonth(new Date()), 'yyyy-MM'))
  const [cost, setCost] = useState(null)

  useEffect(() => {
    if (!(isManager || isFinance || user?.role === 'HR')) return
    opsRpc('camp_month', { p_month: `${month}-01` }).then(r => setCost((r || [])[0] || null)).catch(e => setCost({ error: e.message }))
  }, [month, isManager, isFinance, user?.role, nights.rows])

  const all = [rooms, allocs, nights, tasks, emps]
  if (all.some(x => x.rows === null)) return <LoadingRecords />
  const loadErr = all.find(x => x.err)
  const run = async (fn, msg, ...reloads) => { setErr(''); setOk(''); try { await fn(); setOk(msg); reloads.forEach(r => r.reload()) } catch (e) { setErr(e.message) } }
  const empName = id => (emps.rows.find(e => e.id === id) || {}).name || id
  const roomName = id => (rooms.rows.find(r => r.id === id) || {}).name || '—'
  const d = today()
  const current = allocs.rows.filter(a => a.from_date <= d && (!a.to_date || a.to_date >= d))
  const bedsTotal = rooms.rows.filter(r => r.active).reduce((s, r) => s + r.beds, 0)
  const set = (fn, k) => e => fn(p => ({ ...p, [k]: e.target.value }))

  return (
    <div className="space-y-5">
      <SuccessBanner>{ok}</SuccessBanner><ErrorBox>{err}</ErrorBox>
      {loadErr && <LoadError message={loadErr.err} onRetry={loadErr.reload} />}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="card"><p className="text-xs text-gray-600">Beds</p><p className="text-2xl font-bold text-navy">{bedsTotal}</p></div>
        <div className="card"><p className="text-xs text-gray-600">Allocated tonight</p><p className="text-2xl font-bold text-navy">{current.length}</p></div>
        <div className="card"><p className="text-xs text-gray-600">Open tasks</p><p className="text-2xl font-bold text-navy">{tasks.rows.filter(t => t.status === 'Open').length}</p></div>
        <div className="card"><p className="text-xs text-gray-600">Cost per person per day ({monthLabel(month)})</p>
          <p className="text-2xl font-bold text-navy">{cost?.error ? '—' : cost?.cost_per_person_day != null ? usd(cost.cost_per_person_day) : '—'}</p>
          <input type="month" className="form-input py-1 text-xs mt-1" value={month} onChange={e => setMonth(e.target.value)} />
          {cost && !cost.error && <p className="text-xs text-gray-600 mt-1">{usd(cost.camp_cost)} camp spending / {cost.person_nights} person-nights</p>}
        </div>
      </div>

      {/* Rooms and allocations */}
      <section className="space-y-2">
        <div className="flex items-center gap-2"><h2 className="font-bold text-navy flex-1">Rooms and beds</h2>
          {canEdit && <button className="btn-outline text-sm gap-1" onClick={() => setRoom({ name: '', beds: 1, notes: '' })}><Plus size={14} /> Room</button>}
          {canEdit && rooms.rows.length > 0 && <button className="btn-primary text-sm gap-1" onClick={() => setAlloc({ room_id: '', employee_id: '', guest_name: '', from_date: d, to_date: '' })}><Plus size={14} /> Allocate bed</button>}
        </div>
        {room && <div className="card grid grid-cols-2 sm:grid-cols-4 gap-3 items-end">
          <Input label="Room name" required value={room.name} onChange={set(setRoom, 'name')} />
          <NumberInput label="Beds" min="1" value={room.beds} onChange={set(setRoom, 'beds')} />
          <Input label="Notes" value={room.notes} onChange={set(setRoom, 'notes')} />
          <div className="flex gap-2"><button className="btn-primary flex-1" onClick={() => run(async () => { await opsInsert('camp_rooms', { name: room.name, beds: Number(room.beds), notes: room.notes || null }); setRoom(null) }, 'Room added.', rooms)}>Save</button>
            <button className="btn-outline" onClick={() => setRoom(null)}>Cancel</button></div>
        </div>}
        {alloc && <div className="card grid grid-cols-2 sm:grid-cols-5 gap-3 items-end">
          <Select label="Room" required placeholder="Pick room" options={rooms.rows.filter(r => r.active).map(r => ({ value: r.id, label: `${r.name} (${r.beds} beds)` }))} value={alloc.room_id} onChange={set(setAlloc, 'room_id')} />
          <Select label="Staff member" placeholder="Visitor (type name)" options={emps.rows.map(e => ({ value: e.id, label: e.name }))} value={alloc.employee_id} onChange={set(setAlloc, 'employee_id')} />
          {!alloc.employee_id && <Input label="Visitor name" value={alloc.guest_name} onChange={set(setAlloc, 'guest_name')} />}
          <Input label="From" type="date" value={alloc.from_date} onChange={set(setAlloc, 'from_date')} />
          <Input label="To (blank = open)" type="date" value={alloc.to_date} onChange={set(setAlloc, 'to_date')} />
          <div className="flex gap-2 col-span-2 sm:col-span-5"><button className="btn-primary flex-1" onClick={() => run(async () => {
            if (!alloc.room_id) throw new Error('Pick the room.')
            await opsInsert('camp_allocations', { room_id: alloc.room_id, employee_id: alloc.employee_id || null, guest_name: alloc.employee_id ? null : alloc.guest_name, from_date: alloc.from_date, to_date: alloc.to_date || null }); setAlloc(null)
          }, 'Bed allocated.', allocs)}>Save</button><button className="btn-outline" onClick={() => setAlloc(null)}>Cancel</button></div>
        </div>}
        {rooms.rows.length === 0 ? <EmptyState title="No camp rooms yet" description="Add each room with its number of beds, then allocate beds to people." /> : (
          <Table head={['Room', 'Beds', 'In it now', '']}>
            {rooms.rows.map(r => { const occ = current.filter(a => a.room_id === r.id); return <tr key={r.id} className="border-t">
              <td className="p-2 font-semibold">{r.name}{!r.active && <span className="text-gray-600"> (closed)</span>}</td>
              <td className="p-2">{occ.length} / {r.beds}</td>
              <td className="p-2">{occ.map(a => <span key={a.id} className="inline-flex items-center gap-1 mr-2">{a.employee_id ? empName(a.employee_id) : `${a.guest_name} (visitor)`}
                {canEdit && <button className="text-xs text-teal-700 underline" onClick={() => run(() => opsUpdate('camp_allocations', { id: a.id }, { to_date: d }), 'Checked out today.', allocs)}>out</button>}</span>)}</td>
              <td className="p-2">{canEdit && <button className="text-xs underline" onClick={() => run(() => opsUpdate('camp_rooms', { id: r.id }, { active: !r.active }), r.active ? 'Room closed.' : 'Room reopened.', rooms)}>{r.active ? 'Close' : 'Reopen'}</button>}</td>
            </tr> })}
          </Table>
        )}
      </section>

      {/* Nightly count and meals */}
      <section className="space-y-2">
        <div className="flex items-center gap-2"><h2 className="font-bold text-navy flex-1">Nightly count and meals</h2>
          {canEdit && <button className="btn-primary text-sm gap-1" onClick={() => setNight({ date: d, people: current.length, breakfasts: 0, lunches: 0, dinners: 0, difference_reason: '' })}><Plus size={14} /> Record night</button>}
        </div>
        {night && <div className="card grid grid-cols-2 sm:grid-cols-6 gap-3 items-end">
          <Input label="Night of" type="date" value={night.date} max={d} onChange={set(setNight, 'date')} />
          <NumberInput label="People in camp" min="0" value={night.people} onChange={set(setNight, 'people')} />
          <NumberInput label="Breakfasts" min="0" value={night.breakfasts} onChange={set(setNight, 'breakfasts')} />
          <NumberInput label="Lunches" min="0" value={night.lunches} onChange={set(setNight, 'lunches')} />
          <NumberInput label="Dinners" min="0" value={night.dinners} onChange={set(setNight, 'dinners')} />
          <Input label="Reason if different from beds" value={night.difference_reason} onChange={set(setNight, 'difference_reason')} />
          <div className="flex gap-2 col-span-2 sm:col-span-6"><button className="btn-primary flex-1" onClick={() => run(async () => {
            await opsInsert('camp_nights', { date: night.date, people: Number(night.people), breakfasts: Number(night.breakfasts), lunches: Number(night.lunches), dinners: Number(night.dinners), difference_reason: night.difference_reason || null }); setNight(null)
          }, 'Night recorded.', nights)}>Save</button><button className="btn-outline" onClick={() => setNight(null)}>Cancel</button></div>
        </div>}
        {nights.rows.length === 0 ? <EmptyState title="No nights recorded yet" description="Count the people sleeping in camp each night and the meals served." /> : (
          <Table head={['Night', 'People', 'Beds allocated', 'Breakfast', 'Lunch', 'Dinner', 'Note']}>
            {nights.rows.slice(0, 31).map(n => <tr key={n.id} className="border-t">
              <td className="p-2"><DateText iso={n.date} /></td><td className="p-2 font-semibold">{n.people}</td>
              <td className="p-2">{n.allocated}{n.allocated !== n.people && <Badge color="amber"> differs</Badge>}</td>
              <td className="p-2">{n.breakfasts}</td><td className="p-2">{n.lunches}</td><td className="p-2">{n.dinners}</td>
              <td className="p-2 text-gray-600">{n.difference_reason || ''}</td>
            </tr>)}
          </Table>
        )}
      </section>

      {/* Tasks */}
      <section className="space-y-2">
        <div className="flex items-center gap-2"><h2 className="font-bold text-navy flex-1">Camp maintenance tasks</h2>
          {canEdit && <button className="btn-primary text-sm gap-1" onClick={() => setTask({ title: '', room_id: '', priority: 'Medium', due_date: '', assigned_to: '' })}><Plus size={14} /> Task</button>}
        </div>
        {task && <div className="card grid grid-cols-2 sm:grid-cols-5 gap-3 items-end">
          <Input label="Task" required value={task.title} onChange={set(setTask, 'title')} />
          <Select label="Room" placeholder="General" options={rooms.rows.map(r => ({ value: r.id, label: r.name }))} value={task.room_id} onChange={set(setTask, 'room_id')} />
          <Select label="Priority" options={['Low', 'Medium', 'High']} value={task.priority} onChange={set(setTask, 'priority')} />
          <Input label="Due" type="date" value={task.due_date} onChange={set(setTask, 'due_date')} />
          <Input label="Assigned to" value={task.assigned_to} onChange={set(setTask, 'assigned_to')} />
          <div className="flex gap-2 col-span-2 sm:col-span-5"><button className="btn-primary flex-1" onClick={() => run(async () => {
            await opsInsert('camp_tasks', { title: task.title, room_id: task.room_id || null, priority: task.priority, due_date: task.due_date || null, assigned_to: task.assigned_to || null }); setTask(null)
          }, 'Task added.', tasks)}>Save</button><button className="btn-outline" onClick={() => setTask(null)}>Cancel</button></div>
        </div>}
        {tasks.rows.length === 0 ? <EmptyState title="No camp tasks" description="Log repairs and cleaning jobs; close each with a note of what was done." /> : (
          <Table head={['Task', 'Room', 'Priority', 'Due', 'Status']}>
            {tasks.rows.map(t => <tr key={t.id} className="border-t">
              <td className="p-2 font-semibold">{t.title}{t.assigned_to && <span className="text-gray-600 font-normal"> · {t.assigned_to}</span>}</td>
              <td className="p-2">{roomName(t.room_id)}</td>
              <td className="p-2"><Badge color={t.priority === 'High' ? 'red' : t.priority === 'Medium' ? 'amber' : 'gray'}>{t.priority}</Badge></td>
              <td className="p-2">{t.due_date || '—'}{t.status === 'Open' && t.due_date && t.due_date < d && <Badge color="red"> late</Badge>}</td>
              <td className="p-2">{t.status === 'Done' ? <span><Badge color="green">Done</Badge> <span className="text-xs text-gray-600">{t.done_note} ({t.done_by})</span></span>
                : canEdit ? <span className="flex gap-1"><input className="form-input py-1 text-xs" placeholder="What was done" value={done[t.id] || ''} onChange={e => setDone(p => ({ ...p, [t.id]: e.target.value }))} />
                  <button className="btn-outline text-xs" onClick={() => run(() => opsUpdate('camp_tasks', { id: t.id }, { status: 'Done', done_note: done[t.id] || null }), 'Task closed.', tasks)}>Done</button></span>
                : <Badge color="amber">Open</Badge>}</td>
            </tr>)}
          </Table>
        )}
      </section>
    </div>
  )
}
