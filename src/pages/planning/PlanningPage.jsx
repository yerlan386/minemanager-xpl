import { useEffect, useMemo, useRef, useState } from 'react'
import { addDays, differenceInCalendarDays, format, parseISO, startOfWeek, startOfMonth, addMonths, isValid } from 'date-fns'
import { Plus, Flag, Layers, CalendarDays, AlertTriangle, Trash2 } from 'lucide-react'
import { useLocalData } from '../../hooks/useLocalData'
import { useStaff } from '../../hooks/useStaff'
import { Input, Select, NumberInput } from '../../components/ui/FormField'
import { Modal, useConfirm } from '../../components/ui/Modal'
import { showDate } from '../../lib/dates'
import { useAuth } from '../../context/AuthContext'
import { can } from '../../lib/roles'

// Start-up plan for Njeni operations: phases, tasks and milestones on a Gantt chart.
const STATUSES = ['Not started', 'In progress', 'Blocked', 'Done', 'Cancelled']
const STATUS_COLOR = {
  'Not started': { bar: 'bg-slate-300', fill: 'bg-slate-500', chip: 'bg-slate-100 text-slate-700' },
  'In progress': { bar: 'bg-sky-200',   fill: 'bg-sky-600',   chip: 'bg-sky-100 text-sky-800' },
  'Blocked':     { bar: 'bg-red-200',   fill: 'bg-red-600',   chip: 'bg-red-100 text-red-700' },
  'Done':        { bar: 'bg-green-200', fill: 'bg-green-600', chip: 'bg-green-100 text-green-800' },
  'Cancelled':   { bar: 'bg-gray-200',  fill: 'bg-gray-400',  chip: 'bg-gray-100 text-gray-600' },
}
const ZOOM = { Week: 26, Month: 8 }           // px per day
const ROW = 40
const todayStr = () => format(new Date(), 'yyyy-MM-dd')
const d = s => (s ? parseISO(s) : null)
const ok = s => !!s && isValid(parseISO(s))

const EMPTY = kind => ({
  title: '', kind, phase_id: '', responsible_id: '', responsible: '',
  start_date: kind === 'Phase' ? '' : todayStr(),
  end_date: kind === 'Phase' ? '' : kind === 'Milestone' ? todayStr() : format(addDays(new Date(), 7), 'yyyy-MM-dd'),
  deadline: '', status: 'Not started', progress: 0, depends_on: [], priority: 'Normal', notes: '',
})

export default function PlanningPage() {
  const { user } = useAuth()
  const canEdit = can(user, 'planning_edit')
  const canDelete = can(user, 'users')
  const { rows: tasks, loading, error: loadError, upsert, remove, reload } = useLocalData('plan_tasks')
  const staff = useStaff()
  const [zoom, setZoom] = useState('Week')
  const [who, setWho] = useState('')
  const [hideDone, setHideDone] = useState(false)
  const [form, setForm] = useState(null)
  const [ask, confirmBox] = useConfirm()
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')
  const scroller = useRef(null)

  const personName = t => staff.find(s => s.id === t.responsible_id)?.name || t.responsible || ''
  const byId = useMemo(() => Object.fromEntries(tasks.map(t => [t.id, t])), [tasks])

  // Phase dates roll up from their children when not set.
  const span = t => {
    if (t.kind !== 'Phase') return [t.start_date, t.kind === 'Milestone' ? (t.start_date || t.end_date) : t.end_date]
    const kids = tasks.filter(k => k.phase_id === t.id)
    const starts = [t.start_date, ...kids.map(k => k.start_date)].filter(ok).sort()
    const ends = [t.end_date, ...kids.map(k => k.end_date || k.start_date)].filter(ok).sort()
    return [starts[0], ends[ends.length - 1]]
  }
  const phaseProgress = t => {
    const kids = tasks.filter(k => k.phase_id === t.id && k.status !== 'Cancelled')
    if (!kids.length) return t.progress || 0
    return Math.round(kids.reduce((s, k) => s + (k.status === 'Done' ? 100 : +k.progress || 0), 0) / kids.length)
  }

  // Ordered rows: each phase followed by its items, then items with no phase.
  const rows = useMemo(() => {
    const sortFn = (a, b) => (a.sort_order || 0) - (b.sort_order || 0) || (a.start_date || '9').localeCompare(b.start_date || '9') || a.title.localeCompare(b.title)
    const keep = t => (!hideDone || t.status !== 'Done') && (!who || t.responsible_id === who || t.kind === 'Phase')
    const phases = tasks.filter(t => t.kind === 'Phase').sort(sortFn)
    const out = []
    phases.forEach(p => {
      const kids = tasks.filter(t => t.phase_id === p.id && t.kind !== 'Phase' && keep(t)).sort(sortFn)
      if (!who || kids.length) { out.push({ t: p, depth: 0 }); kids.forEach(k => out.push({ t: k, depth: 1 })) }
    })
    tasks.filter(t => t.kind !== 'Phase' && (!t.phase_id || !byId[t.phase_id]) && keep(t)).sort(sortFn)
      .forEach(t => out.push({ t, depth: 0 }))
    return out
  }, [tasks, hideDone, who, byId])

  // Timeline range
  const allDates = tasks.flatMap(t => [t.start_date, t.end_date, t.deadline]).filter(ok).sort()
  const start = startOfWeek(addDays(d(allDates[0] || todayStr()), -7), { weekStartsOn: 1 })
  const endRaw = addDays(d(allDates[allDates.length - 1] || todayStr()), 21)
  const end = addDays(endRaw, 60 - differenceInCalendarDays(endRaw, start) > 0 ? 60 - differenceInCalendarDays(endRaw, start) : 0)
  const totalDays = differenceInCalendarDays(end, start) + 1
  const px = ZOOM[zoom]
  const x = s => differenceInCalendarDays(d(s), start) * px
  const width = totalDays * px

  // Open the chart scrolled to this week.
  const scrolled = useRef(false)
  useEffect(() => {
    if (!scrolled.current && scroller.current && tasks.length) {
      scroller.current.scrollLeft = Math.max(0, x(todayStr()) - 3 * px)
      scrolled.current = true
    }
  })

  const ticks = useMemo(() => {
    const out = []
    if (zoom === 'Week') {
      for (let t = start; t <= end; t = addDays(t, 7)) out.push({ at: differenceInCalendarDays(t, start) * px, label: format(t, 'd MMM') })
    } else {
      for (let t = startOfMonth(addMonths(start, 1)); t <= end; t = addMonths(t, 1)) out.push({ at: differenceInCalendarDays(t, start) * px, label: format(t, 'MMM yyyy') })
    }
    return out
  }, [zoom, start.getTime(), end.getTime(), px])

  const late = t => t.status !== 'Done' && t.status !== 'Cancelled' && (
    (ok(t.deadline) && t.deadline < todayStr()) || (ok(t.end_date) && t.end_date < todayStr()) ||
    (ok(t.deadline) && ok(t.end_date) && t.end_date > t.deadline))
  const depWarn = t => (t.depends_on || []).some(id => byId[id] && ok(byId[id].end_date || byId[id].start_date) && ok(t.start_date) &&
    t.start_date < (byId[id].end_date || byId[id].start_date))

  const stats = {
    total: tasks.filter(t => t.kind !== 'Phase').length,
    done: tasks.filter(t => t.kind !== 'Phase' && t.status === 'Done').length,
    late: tasks.filter(t => t.kind !== 'Phase' && late(t)).length,
    next: tasks.filter(t => t.kind === 'Milestone' && t.status !== 'Done').sort((a, b) => (a.start_date || '').localeCompare(b.start_date || ''))[0],
  }

  function open(t, kind) {
    setErr('')
    setForm(t ? { ...t, phase_id: t.phase_id || '', responsible_id: t.responsible_id || '', responsible: t.responsible || '',
      deadline: t.deadline || '', depends_on: t.depends_on || [] } : EMPTY(kind))
  }
  const set = f => e => setForm(p => ({ ...p, [f]: e.target.value }))

  async function save() {
    if (!form.title.trim()) return setErr('Give it a name')
    if (form.kind !== 'Milestone' && ok(form.start_date) && ok(form.end_date) && form.end_date < form.start_date) return setErr('End date is before start date')
    setSaving(true); setErr('')
    try {
      const { created_at, updated_at, created_by, ...rec } = form
      const isMs = rec.kind === 'Milestone'
      await upsert({
        ...rec,
        id: rec.id || crypto.randomUUID(),
        title: rec.title.trim(),
        phase_id: rec.kind === 'Phase' ? null : (rec.phase_id || null),
        responsible_id: rec.responsible_id || null,
        responsible: rec.responsible_id ? null : (rec.responsible || null),
        start_date: rec.start_date || null,
        end_date: isMs ? (rec.start_date || null) : (rec.end_date || null),
        deadline: rec.deadline || null,
        progress: rec.status === 'Done' ? 100 : Math.max(0, Math.min(100, +rec.progress || 0)),
        sort_order: +rec.sort_order || 0,
      })
      setForm(null)
    } catch (e) { setErr(e.message) }
    setSaving(false)
  }

  async function del() {
    if (!form?.id) return
    const yes = await ask({ title: 'Delete this plan item?', rows: [['Item', form.title], ['Type', form.kind], ['Start', form.start_date ? showDate(form.start_date) : null],
      ['End', form.end_date ? showDate(form.end_date) : null], ['Deadline', form.deadline ? showDate(form.deadline) : null]] })
    if (!yes) return
    await remove(form.id)
    setForm(null)
  }

  const phases = tasks.filter(t => t.kind === 'Phase')
  const depOptions = form ? tasks.filter(t => t.id !== form.id && t.kind !== 'Phase') : []

  return (
    <div className="space-y-4">
      {confirmBox}
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <h1 className="text-xl font-bold text-navy">Njeni start-up plan</h1>
          <p className="text-xs text-gray-600">Phases, tasks and milestones to start operations</p>
        </div>
        {canEdit && (
          <div className="flex gap-2">
            <button onClick={() => open(null, 'Phase')} className="btn-outline gap-1 text-sm"><Layers size={16} /> Phase</button>
            <button onClick={() => open(null, 'Task')} className="btn-primary gap-1 text-sm"><Plus size={16} /> Task</button>
            <button onClick={() => open(null, 'Milestone')} className="btn-outline gap-1 text-sm"><Flag size={16} /> Milestone</button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        <div className="card"><p className="text-xs text-gray-600">Tasks done</p><p className="font-bold text-navy">{stats.done} / {stats.total}</p></div>
        <div className="card"><p className="text-xs text-gray-600">Late / at risk</p><p className={`font-bold ${stats.late ? 'text-red-600' : 'text-navy'}`}>{stats.late}</p></div>
        <div className="card col-span-2"><p className="text-xs text-gray-600">Next milestone</p>
          {stats.next ? <p className="font-bold text-navy truncate">{`${stats.next.title} · ${stats.next.start_date ? format(d(stats.next.start_date), 'EEE d MMM') : 'no date'}`}</p>
            : <p className="text-sm text-gray-700">No milestones yet{canEdit && <> – <button type="button" onClick={() => open(null, 'Milestone')} className="font-semibold text-navy underline min-h-[44px] sm:min-h-0">add one</button></>}</p>}</div>
      </div>

      <div className="flex gap-2 flex-wrap items-center">
        <div className="hidden sm:flex gap-1 bg-gray-100 rounded-xl p-1" role="group" aria-label="Chart scale">
          {Object.keys(ZOOM).map(z => (
            <button key={z} onClick={() => setZoom(z)} aria-pressed={zoom === z} className={`px-3 min-h-[36px] text-sm rounded-lg font-semibold ${zoom === z ? 'bg-white text-navy shadow-sm' : 'text-gray-600'}`}>{z === 'Week' ? 'Weeks' : 'Months'}</button>
          ))}
        </div>
        <select aria-label="Show tasks for" className="form-select w-auto text-sm" value={who} onChange={e => setWho(e.target.value)}>
          <option value="">Everyone</option>
          {staff.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <label className="text-sm text-gray-700 flex items-center gap-2 min-h-[44px] px-1">
          <input type="checkbox" className="w-5 h-5" checked={hideDone} onChange={e => setHideDone(e.target.checked)} /> Hide done
        </label>
        <button onClick={() => scroller.current && (scroller.current.scrollLeft = Math.max(0, x(todayStr()) - 120))}
          className="hidden sm:flex text-sm text-navy font-semibold items-center gap-1 min-h-[44px] px-2"><CalendarDays size={16} /> Today</button>
      </div>

      {loadError && (
        <div className="card border border-red-200 bg-red-50 text-sm text-red-700 flex items-center justify-between gap-2">
          <span>Could not load the plan from the server: {loadError}. Nothing has been deleted.</span>
          <button onClick={reload} className="btn-outline text-sm shrink-0">Try again</button>
        </div>
      )}

      {!tasks.length && (loading || loadError) ? (
        loadError ? null : <div className="card text-center py-12 text-gray-600">Loading the plan…</div>
      ) : !tasks.length ? (
        <div className="card text-center py-12 text-gray-600">
          <p className="font-semibold text-navy">No plan yet</p>
          <p className="text-sm mt-1">{canEdit ? 'Start with a phase (e.g. "Site establishment"), then add tasks and milestones under it.' : 'The Manager has not added the plan yet.'}</p>
        </div>
      ) : (<>
        {/* Phones: the plan as a list grouped by phase (the chart needs a wider screen) */}
        <div className="sm:hidden space-y-2" role="list" aria-label="Plan items">
          {rows.map(({ t, depth }) => {
            const isPhase = t.kind === 'Phase'
            const s = isPhase ? null : t.status || 'Not started'
            const dates = isPhase ? null : t.kind === 'Milestone' ? (t.start_date || t.end_date) : [t.start_date, t.end_date].filter(ok).map(v => format(d(v), 'd MMM')).join(' – ')
            return (
              <button key={t.id} role="listitem" onClick={() => open(t)}
                className={`w-full text-left rounded-xl border px-3 py-2.5 min-h-[52px] ${isPhase ? 'bg-navy text-white border-navy mt-3' : 'bg-white border-gray-200'} ${depth ? 'ml-3 w-[calc(100%-0.75rem)]' : ''}`}>
                {isPhase ? (
                  <div className="flex items-center justify-between gap-2"><span className="font-bold">{t.title}</span><span className="text-xs text-white/80">{`${phaseProgress(t)}% complete`}</span></div>
                ) : (<>
                  <div className="flex items-start justify-between gap-2">
                    <span className={`font-semibold text-navy ${s === 'Done' ? 'line-through text-gray-600' : ''}`}>{t.kind === 'Milestone' && '◆ '}{t.title}</span>
                    <span className={`shrink-0 px-2 py-0.5 rounded text-xs font-semibold ${STATUS_COLOR[s]?.chip || ''}`}>{s}</span>
                  </div>
                  <p className="text-xs text-gray-600 mt-0.5">{[personName(t), t.kind === 'Milestone' && dates ? format(d(dates), 'd MMM') : dates, ok(t.deadline) ? `due ${format(d(t.deadline), 'd MMM')}` : null].filter(Boolean).join(' · ')}
                    {late(t) && <span className="ml-1 font-semibold text-red-700">· late</span>}</p>
                </>)}
              </button>)
          })}
        </div>
        <div className="card p-0 overflow-hidden hidden sm:block">
          <div className="flex">
            {/* Left: task list */}
            <div className="w-36 sm:w-56 lg:w-72 shrink-0 border-r border-gray-200 bg-white z-10">
              <div className="h-10 border-b border-gray-200 bg-slate px-2 flex items-center text-xs font-semibold text-gray-600">Item · responsible</div>
              {rows.map(({ t, depth }) => (
                <button key={t.id} onClick={() => open(t)} style={{ height: ROW }}
                  className={`w-full text-left px-2 border-b border-gray-100 flex items-center gap-1 hover:bg-slate ${t.kind === 'Phase' ? 'bg-navy/5' : ''}`}>
                  <span style={{ width: depth * 14 }} className="shrink-0" />
                  {t.kind === 'Milestone' && <Flag size={12} className="text-amber-600 shrink-0" />}
                  <div className="min-w-0 flex-1">
                    <p className={`truncate text-xs ${t.kind === 'Phase' ? 'font-bold text-navy' : 'font-semibold text-gray-800'} ${t.status === 'Done' ? 'line-through text-gray-600' : ''}`}>{t.title}</p>
                    <p className="truncate text-[10px] text-gray-600">
                      {t.kind === 'Phase' ? `${phaseProgress(t)}% complete` : personName(t) || 'Unassigned'}
                      {t.deadline && t.kind !== 'Phase' ? ` · due ${format(d(t.deadline), 'd MMM')}` : ''}
                    </p>
                  </div>
                  {late(t) && <AlertTriangle size={13} className="text-red-500 shrink-0" title="Late or past deadline" />}
                  {depWarn(t) && <AlertTriangle size={13} className="text-amber-500 shrink-0" title="Starts before something it depends on ends" />}
                </button>
              ))}
            </div>

            {/* Right: timeline */}
            <div ref={scroller} className="overflow-x-auto flex-1">
              <div style={{ width }} className="relative">
                <div className="h-10 border-b border-gray-200 bg-slate relative">
                  {ticks.map(tk => (
                    <div key={tk.at} style={{ left: tk.at }} className="absolute top-0 h-full border-l border-gray-200 pl-1 text-[10px] text-gray-600 pt-3 whitespace-nowrap">{tk.label}</div>
                  ))}
                </div>
                <div className="relative" style={{ height: rows.length * ROW }}>
                  {ticks.map(tk => <div key={tk.at} style={{ left: tk.at }} className="absolute top-0 bottom-0 border-l border-gray-100" />)}
                  {/* today line */}
                  <div style={{ left: x(todayStr()) + px / 2 }} className="absolute top-0 bottom-0 w-0.5 bg-teal z-10" title="Today" />

                  {/* dependency arrows */}
                  <svg className="absolute inset-0 pointer-events-none" width={width} height={rows.length * ROW}>
                    <defs><marker id="arr" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6 z" fill="#94a3b8" /></marker></defs>
                    {rows.map(({ t }, i) => (t.depends_on || []).map(depId => {
                      const j = rows.findIndex(r => r.t.id === depId)
                      if (j < 0) return null
                      const [ds, de] = span(rows[j].t); const [ts] = span(t)
                      if (!ok(de || ds) || !ok(ts)) return null
                      const x1 = x(de || ds) + px, y1 = j * ROW + ROW / 2, x2 = x(ts), y2 = i * ROW + ROW / 2
                      const mid = Math.max(x1 + 6, Math.min(x2 - 6, x1 + 12))
                      return <path key={t.id + depId} d={`M${x1},${y1} H${mid} V${y2} H${x2 - 2}`} fill="none" stroke="#94a3b8" strokeWidth="1.5" markerEnd="url(#arr)" />
                    }))}
                  </svg>

                  {rows.map(({ t }, i) => {
                    const [s, e] = span(t)
                    const top = i * ROW
                    const c = STATUS_COLOR[t.status] || STATUS_COLOR['Not started']
                    const prog = t.kind === 'Phase' ? phaseProgress(t) : (t.status === 'Done' ? 100 : +t.progress || 0)
                    return (
                      <div key={t.id} style={{ top, height: ROW }} className="absolute left-0 right-0 border-b border-gray-50">
                        {ok(s) && t.kind === 'Milestone' && (
                          <button onClick={() => open(t)} title={`${t.title} · ${s}`} style={{ left: x(s) + px / 2 - 8, top: ROW / 2 - 8 }}
                            className={`absolute w-4 h-4 rotate-45 ${t.status === 'Done' ? 'bg-green-600' : late(t) ? 'bg-red-600' : 'bg-amber-500'} shadow`} />
                        )}
                        {ok(s) && ok(e) && t.kind !== 'Milestone' && (
                          <button onClick={() => open(t)} title={`${t.title}: ${s} → ${e} · ${prog}%`}
                            style={{ left: x(s), width: Math.max(px, x(e) - x(s) + px), top: t.kind === 'Phase' ? 14 : 9, height: t.kind === 'Phase' ? 12 : 22 }}
                            className={`absolute rounded-md overflow-hidden ${t.kind === 'Phase' ? 'bg-navy/30' : c.bar} ${late(t) ? 'ring-2 ring-red-400' : ''}`}>
                            <div style={{ width: `${prog}%` }} className={`h-full ${t.kind === 'Phase' ? 'bg-navy' : c.fill} opacity-80`} />
                            {t.kind !== 'Phase' && zoom === 'Week' && (
                              <span className="absolute inset-0 px-1.5 text-[10px] font-semibold text-gray-800 truncate leading-[22px] text-left">{personName(t)}</span>
                            )}
                          </button>
                        )}
                        {ok(t.deadline) && t.kind !== 'Phase' && (
                          <div style={{ left: x(t.deadline) + px - 1, top: 4, height: ROW - 8 }} className="absolute w-0.5 bg-red-500" title={`Deadline ${t.deadline}`} />
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      </>)}

      <div className="hidden sm:flex flex-wrap gap-2 text-xs text-gray-600">
        {STATUSES.map(s => <span key={s} className={`px-2 py-0.5 rounded ${STATUS_COLOR[s].chip}`}>{s}</span>)}
        <span className="flex items-center gap-1"><span className="w-3 h-3 rotate-45 bg-amber-500 inline-block" /> milestone</span>
        <span className="flex items-center gap-1"><span className="w-0.5 h-3 bg-red-500 inline-block" /> deadline</span>
        <span className="flex items-center gap-1"><span className="w-0.5 h-3 bg-teal inline-block" /> today</span>
      </div>

      <Modal open={!!form} onClose={() => setForm(null)} title={form?.id ? (canEdit ? `Edit ${form?.kind?.toLowerCase()}` : form?.title) : `New ${form?.kind?.toLowerCase()}`}>
        {form && (
          <fieldset disabled={!canEdit} className="space-y-4">
            <Input label="Name" value={form.title} onChange={set('title')} placeholder="e.g. Commission scrubber" required />
            <div className="grid grid-cols-2 gap-3">
              <Select label="Type" value={form.kind} onChange={set('kind')} options={['Phase', 'Task', 'Milestone']} />
              {form.kind !== 'Phase'
                ? <Select label="Phase" value={form.phase_id} onChange={set('phase_id')} placeholder="— none —"
                    options={phases.map(p => ({ value: p.id, label: p.title }))} />
                : <NumberInput label="Order" value={form.sort_order ?? 0} onChange={set('sort_order')} />}
            </div>
            {form.kind !== 'Phase' && <>
              <div className="grid grid-cols-2 gap-3">
                <Select label="Responsible" value={form.responsible_id} onChange={set('responsible_id')} placeholder="— someone else —"
                  options={staff.map(s => ({ value: s.id, label: s.name }))} />
                {!form.responsible_id
                  ? <Input label="Or name (contractor etc.)" value={form.responsible} onChange={set('responsible')} />
                  : <Select label="Priority" value={form.priority} onChange={set('priority')} options={['Low', 'Normal', 'High', 'Critical']} />}
              </div>
            </>}
            <div className="grid grid-cols-2 gap-3">
              <Input label={form.kind === 'Milestone' ? 'Date' : 'Start'} type="date" value={form.start_date || ''} onChange={set('start_date')} />
              {form.kind !== 'Milestone' && <Input label="End" type="date" value={form.end_date || ''} onChange={set('end_date')}
                hint={form.kind === 'Phase' ? 'Leave blank to follow its tasks' : ''} />}
              {form.kind !== 'Phase' && <Input label="Deadline" type="date" value={form.deadline || ''} onChange={set('deadline')} hint="Hard date it must be done by" />}
            </div>
            {form.kind !== 'Phase' && <>
              <div className="grid grid-cols-2 gap-3">
                <Select label="Status" value={form.status} onChange={set('status')} options={STATUSES} />
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1">Progress: {form.status === 'Done' ? 100 : form.progress}%</label>
                  <input type="range" min="0" max="100" step="5" value={form.status === 'Done' ? 100 : form.progress} onChange={set('progress')} className="w-full" />
                </div>
              </div>
              {depOptions.length > 0 && (
                <div>
                  <p className="text-sm font-semibold text-gray-700 mb-1">Depends on (must finish first)</p>
                  <div className="max-h-32 overflow-y-auto border rounded-xl p-2 space-y-1">
                    {depOptions.map(o => (
                      <label key={o.id} className="flex items-center gap-2 text-sm">
                        <input type="checkbox" checked={form.depends_on.includes(o.id)}
                          onChange={e => setForm(p => ({ ...p, depends_on: e.target.checked ? [...p.depends_on, o.id] : p.depends_on.filter(x => x !== o.id) }))} />
                        <span className="truncate">{o.title}</span>
                        {o.end_date && <span className="text-xs text-gray-600 shrink-0">ends {format(d(o.end_date), 'd MMM')}</span>}
                      </label>
                    ))}
                  </div>
                  {depWarn(form) && <p className="text-xs text-amber-600 mt-1">This starts before something it depends on is finished.</p>}
                </div>
              )}
            </>}
            <Input label="Notes" value={form.notes || ''} onChange={set('notes')} />
            {err && <p className="text-sm text-red-600">{err}</p>}
            {canEdit && (
              <div className="flex gap-3 pt-2">
                {form.id && canDelete && <button type="button" onClick={del} className="btn-outline text-red-600 px-3"><Trash2 size={16} /></button>}
                <button type="button" onClick={() => setForm(null)} className="btn-cancel">Cancel</button>
                <button type="button" onClick={save} disabled={saving} className="btn-primary flex-1">{saving ? '…' : 'Save'}</button>
              </div>
            )}
          </fieldset>
        )}
      </Modal>
    </div>
  )
}
