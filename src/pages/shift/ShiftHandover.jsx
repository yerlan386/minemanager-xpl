import { useState, useEffect } from 'react'
import { useNavigate, useParams, Link } from 'react-router-dom'
import { format, parseISO } from 'date-fns'
import { CheckCircle2, Download, ArrowLeft, Pickaxe } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { dbUpsert, dbSelect } from '../../lib/supabase'
import { useAutoSave } from '../../hooks/useAutoSave'
import { Input, Select, VoiceTextarea, NumberInput } from '../../components/ui/FormField'
import { useStaff } from '../../hooks/useStaff'
import { SHIFT_TYPES } from '../../data/constants'
import { StatusBadge, Badge } from '../../components/ui/Badge'
import { EmptyState } from '../../components/ui/EmptyState'
import { LoadingRecords } from '../../components/ui/States'
import { generateHandoverPDF } from '../../lib/pdfExport'
import { can } from '../../lib/roles'
import { rules, check, today, friendlyError } from '../../lib/validate'

// Handover: no gold weight. It may say "clean-up due", never the gold amount.
const STATUS_OPTIONS = [
  { value: 'Normal',   label: 'Normal' },
  { value: 'Caution',  label: 'Caution' },
  { value: 'Critical', label: 'Critical' }
]

const blank = () => ({
  id: crypto.randomUUID(),
  date: today(),
  shift: 'Day',
  outgoing_supervisor_id: '',
  incoming_supervisor_id: '',
  ore_processed: '',
  workers_on_site: '',
  incidents_summary: '',
  equipment_status: '',
  outstanding_tasks: '',
  safety_notes: '',
  overall_status: 'Normal',
  submitted: false,
})

export function validateHandover(f, { submit }) {
  const errors = check(f, {
    date: [rules.required('Date'), rules.notFuture('Date')],
    shift: [rules.required('Shift')],
    ore_processed: [rules.nonNegative('Ore processed')],
    workers_on_site: [rules.nonNegative('Workers on site'), rules.wholeNumber('Workers on site')],
  })
  if (submit && !f.outgoing_supervisor_id) errors.outgoing_supervisor_id = 'Pick the outgoing person.'
  if (submit && !f.incoming_supervisor_id) errors.incoming_supervisor_id = 'Pick the incoming person.'
  if (f.outgoing_supervisor_id && f.outgoing_supervisor_id === f.incoming_supervisor_id) {
    errors.incoming_supervisor_id = 'Incoming person cannot be the same as the outgoing person.'
  }
  return errors
}

export default function ShiftHandover() {
  const staff = useStaff()
  const PEOPLE = staff.map(e => ({ value: e.id, label: e.role ? `${e.name} · ${e.role}` : e.name }))
  const { id } = useParams()
  const navigate = useNavigate()
  const { user } = useAuth()
  const isNew = !id || id === 'new'
  const canWrite = can(user, 'shift_write')
  const [form, setForm] = useState(undefined)
  const [errors, setErrors] = useState({})
  const [justSubmitted, setJustSubmitted] = useState(false)
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState('')

  const { saveDraft, loadDraft, clearDraft } = useAutoSave(`handover_${isNew ? 'new' : id}`, form)

  useEffect(() => {
    if (!isNew) {
      dbSelect('shift_handovers', { id }).then(({ data }) => setForm(data?.[0] ? { ...blank(), ...data[0] } : null))
    } else {
      const draft = loadDraft()
      setForm(draft?.data?.id && !draft.data.submitted ? { ...blank(), ...draft.data } : blank())
    }
  }, [id])

  if (form === undefined) return <LoadingRecords text="Loading handover…" />
  if (form === null) return <EmptyState icon={Pickaxe} title="Handover not found" description="It may have been deleted, or your role cannot see it."
    action={<Link to="/shift" className="btn-primary">Back to Shift</Link>} />

  const locked = !!form.submitted || !canWrite
  const set = field => e => setForm(p => ({ ...p, [field]: e.target.value }))
  const personName = pid => staff.find(s => s.id === pid)?.name || '—'

  async function handleSave(submit) {
    const errs = validateHandover(form, { submit })
    setErrors(errs)
    if (Object.keys(errs).length) return
    setSaving(true)
    const record = {
      ...form,
      ore_processed: form.ore_processed === '' ? null : Number(form.ore_processed),
      workers_on_site: form.workers_on_site === '' ? null : Number(form.workers_on_site),
      outgoing_supervisor_id: form.outgoing_supervisor_id || null,
      incoming_supervisor_id: form.incoming_supervisor_id || null,
      submitted: submit,
      submitted_by: submit ? user?.name : null,
      submitted_at: submit ? new Date().toISOString() : null,
      created_by: form.created_by || user?.name,
      created_at: form.created_at || new Date().toISOString(),
    }
    const { error, queued } = await dbUpsert('shift_handovers', record)
    setSaving(false)
    if (error) { setErrors({ form: friendlyError(error) }); return }
    setForm(record)
    if (submit) { clearDraft(); setJustSubmitted(queued ? 'queued' : 'sent') }
    else {
      saveDraft()
      setMsg(queued ? 'Draft saved on this phone. Waiting to send.' : 'Draft saved.')
      setTimeout(() => setMsg(''), 4000)
      if (isNew) navigate(`/shift/handover/${record.id}`, { replace: true })
    }
  }

  if (justSubmitted) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-center space-y-4">
        <div className="w-20 h-20 bg-green-100 rounded-full flex items-center justify-center">
          <CheckCircle2 size={40} className="text-green-700" />
        </div>
        <h2 className="text-xl font-bold text-navy">Handover submitted</h2>
        <p className="text-gray-700 text-sm">{justSubmitted === 'queued' ? 'Saved on this phone. It will send when there is signal.' : 'Saved. It is now locked.'}</p>
        <div className="flex gap-3">
          <button onClick={() => navigate('/shift')} className="btn-outline">Back to Shift</button>
          <button onClick={() => generateHandoverPDF(form, personName)} className="btn-primary gap-2"><Download size={18} /> Download PDF</button>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <button onClick={() => navigate('/shift')} className="p-2 hover:bg-gray-100 rounded-xl" aria-label="Back">
          <ArrowLeft size={20} className="text-navy" />
        </button>
        <div className="flex-1">
          <h1 className="text-xl font-bold text-navy">
            {isNew ? 'New handover' : `${form.shift} shift · ${form.date ? format(parseISO(form.date), 'd MMM yyyy') : ''}`}
          </h1>
          <div className="flex gap-2 mt-1">
            <Badge color={form.submitted ? 'green' : 'amber'}>{form.submitted ? 'Submitted · locked' : 'Draft'}</Badge>
            <StatusBadge status={form.overall_status || 'Normal'} />
          </div>
        </div>
        {form.submitted && (
          <button onClick={() => generateHandoverPDF(form, personName)} className="btn-outline text-sm py-2 gap-1.5"><Download size={16} /> PDF</button>
        )}
      </div>
      {msg && <p role="status" className="bg-green-50 border border-green-200 text-green-800 rounded-2xl px-4 py-3 text-sm font-semibold">{msg}</p>}

      <div className="card space-y-4">
        <h3 className="font-bold text-navy text-sm">Shift and people</h3>
        <div className="grid grid-cols-2 gap-4">
          <Input label="Date" type="date" value={form.date} max={today()} onChange={set('date')} required disabled={locked} error={errors.date} />
          <Select label="Shift" value={form.shift} onChange={set('shift')} options={SHIFT_TYPES} required disabled={locked} error={errors.shift} />
        </div>
        <Select label="Outgoing person" value={form.outgoing_supervisor_id || ''} onChange={set('outgoing_supervisor_id')}
          options={PEOPLE} placeholder="Pick from active staff…" required disabled={locked} error={errors.outgoing_supervisor_id} />
        <Select label="Incoming person" value={form.incoming_supervisor_id || ''} onChange={set('incoming_supervisor_id')}
          options={PEOPLE.filter(p => p.value !== form.outgoing_supervisor_id)} placeholder="Pick from active staff…" required disabled={locked}
          error={errors.incoming_supervisor_id} />
      </div>

      <div className="card space-y-4">
        <h3 className="font-bold text-navy text-sm">Plant</h3>
        <div className="grid grid-cols-2 gap-3">
          <NumberInput label="Ore processed" suffix="t" value={form.ore_processed ?? ''} onChange={set('ore_processed')} placeholder="0.0"
            disabled={locked} min="0" step="0.1" inputMode="decimal" error={errors.ore_processed} />
          <NumberInput label="Workers on site" value={form.workers_on_site ?? ''} onChange={set('workers_on_site')} placeholder="0"
            disabled={locked} min="0" step="1" inputMode="numeric" error={errors.workers_on_site} />
        </div>
        <div>
          <p className="form-label">Plant status</p>
          <div className="grid grid-cols-3 gap-3">
            {STATUS_OPTIONS.map(o => (
              <button key={o.value} type="button" disabled={locked}
                onClick={() => setForm(p => ({ ...p, overall_status: o.value }))}
                className={`py-3 px-3 rounded-xl border-2 text-sm font-semibold text-center min-h-[48px] ${
                  form.overall_status === o.value
                    ? o.value === 'Normal' ? 'border-green-600 bg-green-50 text-green-800'
                      : o.value === 'Caution' ? 'border-amber-500 bg-amber-50 text-amber-800'
                      : 'border-red-600 bg-red-50 text-red-800'
                    : 'border-gray-200 bg-white text-gray-700'}`}>
                {o.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="card space-y-4">
        <h3 className="font-bold text-navy text-sm">Notes for the next shift</h3>
        <VoiceTextarea label="Machines down" name="equipment_status" value={form.equipment_status || ''}
          onChange={set('equipment_status')} placeholder="Which machines are down and why…" disabled={locked} />
        <VoiceTextarea label="Work in progress and actions for next shift" name="outstanding_tasks" value={form.outstanding_tasks || ''}
          onChange={set('outstanding_tasks')} placeholder="What the incoming shift must do. You may write 'clean-up due', never a gold amount." disabled={locked} />
        <VoiceTextarea label="Safety issues" name="safety_notes" value={form.safety_notes || ''}
          onChange={set('safety_notes')} placeholder="Hazards, near-misses, instructions…" disabled={locked} />
        <VoiceTextarea label="Incidents" name="incidents_summary" value={form.incidents_summary || ''}
          onChange={set('incidents_summary')} placeholder="Any incidents this shift…" disabled={locked} />
      </div>

      {!locked && (
        <>
          {errors.form && <p role="alert" className="text-sm text-red-700 bg-red-50 rounded-xl px-3 py-2">{errors.form}</p>}
          <div className="flex gap-3 pb-2">
            <button onClick={() => handleSave(false)} disabled={saving} className="btn-outline flex-1">Save draft</button>
            <button onClick={() => handleSave(true)} disabled={saving} className="btn-primary flex-1">{saving ? 'Saving…' : 'Submit handover'}</button>
          </div>
        </>
      )}
      {form.submitted && (
        <p className="text-xs text-gray-600">Submitted by {form.submitted_by || '—'}{form.submitted_at ? ` on ${format(parseISO(form.submitted_at), 'd MMM yyyy HH:mm')}` : ''}. Submitted handovers cannot be changed.</p>
      )}
    </div>
  )
}
