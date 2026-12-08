import { useState } from 'react'
import { format } from 'date-fns'
import { Lock, Plus, ShieldAlert, CheckCircle2 } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { can } from '../../lib/roles'
import { useLocalData } from '../../hooks/useLocalData'
import { Select, Input, NumberInput } from '../../components/ui/FormField'
import { Modal } from '../../components/ui/Modal'
import { Badge } from '../../components/ui/Badge'
import { useStaff } from '../../hooks/useStaff'
import { SHIFT_TYPES } from '../../data/constants'

// Hard-coded access — no exceptions per spec
// Hard-coded per spec; see src/lib/roles.js and supabase/harden_rls.sql

const CLEANUP_EMPTY = {
  date: format(new Date(), 'yyyy-MM-dd'),
  shift: 'Day',
  sluice_cleaned_by: '', witness_1: '', witness_2: '',
  concentrate_weight_kg: '', notes: ''
}

const POUR_EMPTY = {
  date: format(new Date(), 'yyyy-MM-dd'),
  gross_weight_g: '', fine_gold_estimate_g: '',
  pour_date: '', supervisor_present: '', witness_present: '', notes: ''
}

const CUSTODY_EMPTY = {
  date: format(new Date(), 'yyyy-MM-dd'),
  transfer_type: 'To Fidelity Printers',
  weight_g: '', recipient_name: '', receipt_reference: '',
  handed_over_by: '', received_by: ''
}

const TRANSFER_TYPES = ['To Fidelity Printers', 'To Buyer', 'Internal Transfer']

function GoldRecordCard({ title, items, fields }) {
  return (
    <div className="card">
      <p className="text-xs font-bold text-gray-400 uppercase tracking-wide mb-3">{title}</p>
      {items.length === 0 ? (
        <p className="text-sm text-gray-400 text-center py-4">No records yet</p>
      ) : (
        <div className="space-y-3">
          {[...items].reverse().slice(0, 5).map(item => (
            <div key={item.id} className="border-b border-gray-100 pb-3 last:border-0 last:pb-0">
              {fields.map(f => (
                <div key={f.key} className="flex justify-between text-sm mb-0.5">
                  <span className="text-gray-600">{f.label}</span>
                  <span className={`font-semibold text-navy ${f.highlight ? 'text-gold text-base' : ''}`}>
                    {item[f.key] ?? '—'}{f.suffix ? ` ${f.suffix}` : ''}
                  </span>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export default function GoldRoom() {
  const { user } = useAuth()
  const staff = useStaff()
  const { rows: cleanups, upsert: upsertCleanup } = useLocalData('goldroom_cleanups')
  const { rows: pours, upsert: upsertPour } = useLocalData('goldroom_pours')
  const { rows: custody, upsert: upsertCustody } = useLocalData('goldroom_custody')
  const [tab, setTab] = useState('cleanup')
  const [modal, setModal] = useState(false)
  const [form, setForm] = useState({})
  const [saving, setSaving] = useState(false)
  const [confirmed, setConfirmed] = useState(false)

  if (!can(user, 'goldroom')) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center space-y-4">
        <div className="w-20 h-20 bg-red-100 rounded-full flex items-center justify-center">
          <ShieldAlert size={36} className="text-red-600" />
        </div>
        <h2 className="text-xl font-bold text-navy">Access Restricted</h2>
        <p className="text-gray-600 text-sm max-w-xs">
          Gold Room is open only to Manager, Finance (view) and Goldroom.
        </p>
      </div>
    )
  }

  const supervisors = staff.map(e => ({ value: e.name, label: e.name }))
  const canWrite = can(user, 'goldroom_write')
  const [errors, setErrors] = [form._errors || {}, errs => setForm(p => ({ ...p, _errors: errs }))]

  function set(f) { return e => setForm(p => ({ ...p, [f]: e.target.value })) }

  function openNew() {
    const empty = tab === 'cleanup' ? CLEANUP_EMPTY : tab === 'pour' ? POUR_EMPTY : CUSTODY_EMPTY
    setForm(empty)
    setConfirmed(false)
    setModal(true)
  }

  async function handleSubmit() {
    // Every field is required; weights cannot be negative; people must differ.
    const errs = {}
    const req = (k, label) => { if (form[k] === '' || form[k] == null) errs[k] = `${label} is required.` }
    const nonNeg = (k, label) => { if (form[k] !== '' && form[k] != null && Number(form[k]) < 0) errs[k] = `${label} cannot be negative.` }
    if (tab === 'cleanup') {
      req('date', 'Date'); req('sluice_cleaned_by', 'Goldroom person'); req('witness_1', 'Witness 1'); req('witness_2', 'Witness 2')
      req('concentrate_weight_kg', 'Concentrate weight'); nonNeg('concentrate_weight_kg', 'Concentrate weight')
      if (form.witness_1 && form.witness_1 === form.witness_2) errs.witness_2 = 'Witness 2 must be a different person from Witness 1.'
      if (form.sluice_cleaned_by && [form.witness_1, form.witness_2].includes(form.sluice_cleaned_by)) errs.sluice_cleaned_by = 'The Goldroom person cannot also be a witness.'
    }
    if (tab === 'pour') {
      req('pour_date', 'Date of pour'); req('gross_weight_g', 'Gross weight'); req('fine_gold_estimate_g', 'Fine gold estimate')
      req('supervisor_present', 'Supervisor present'); req('witness_present', 'Witness present')
      nonNeg('gross_weight_g', 'Gross weight'); nonNeg('fine_gold_estimate_g', 'Fine gold estimate')
      if (!errs.fine_gold_estimate_g && Number(form.fine_gold_estimate_g) > Number(form.gross_weight_g)) errs.fine_gold_estimate_g = 'Fine gold cannot be more than the gross weight.'
      if (form.supervisor_present && form.supervisor_present === form.witness_present) errs.witness_present = 'Witness must be a different person from the supervisor.'
    }
    if (tab === 'custody') {
      req('date', 'Date'); req('transfer_type', 'Transfer type'); req('weight_g', 'Weight'); req('recipient_name', 'Recipient')
      req('receipt_reference', 'Receipt reference'); req('handed_over_by', 'Handed over by'); req('received_by', 'Received by')
      nonNeg('weight_g', 'Weight')
      if (form.handed_over_by && form.handed_over_by === form.received_by) errs.received_by = 'From and to cannot be the same person.'
    }
    const dateKey = tab === 'pour' ? 'pour_date' : 'date'
    if (form[dateKey] && form[dateKey] > format(new Date(), 'yyyy-MM-dd')) errs[dateKey] = 'Date cannot be in the future.'
    setErrors(errs)
    if (Object.keys(errs).length) return
    setSaving(true)
    const { _errors, ...clean } = form
    const record = {
      ...clean,
      ...(tab === 'pour' ? { date: form.pour_date } : {}),   // one date only: Date of Pour
      id: crypto.randomUUID(),
      submitted_by: user?.name,
      submitted_at: new Date().toISOString(),
      locked: true
    }
    const upsert = tab === 'cleanup' ? upsertCleanup : tab === 'pour' ? upsertPour : upsertCustody
    try { await upsert(record) } catch (e) { setSaving(false); setErrors({ form: e.message }); return }
    setSaving(false)
    setModal(false)
    setConfirmed(true)
    setTimeout(() => setConfirmed(false), 3000)
  }

  const tabs = [
    { key: 'cleanup', label: 'Clean-Up' },
    { key: 'pour', label: 'Pour Record' },
    { key: 'custody', label: 'Chain of Custody' }
  ]

  const totalFineGold = pours.reduce((s, p) => s + (parseFloat(p.fine_gold_estimate_g) || 0), 0)

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="bg-navy rounded-2xl px-5 py-4 flex items-center gap-4">
        <div className="w-12 h-12 bg-gold rounded-xl flex items-center justify-center shrink-0">
          <Lock size={24} className="text-navy" />
        </div>
        <div>
          <h1 className="text-xl font-bold text-white">Gold Room</h1>
          <p className="text-gold text-xs font-semibold">Manager · Finance · Goldroom only</p>
        </div>
      </div>

      {confirmed && (
        <div className="flex items-center gap-3 bg-green-50 border border-green-200 rounded-2xl px-4 py-3">
          <CheckCircle2 size={20} className="text-green-600" />
          <p className="text-sm font-semibold text-green-700">Record submitted and locked.</p>
        </div>
      )}

      {/* KPI */}
      <div className="grid grid-cols-3 gap-3">
        <div className="card text-center">
          <p className="text-xs text-gray-600">Clean-Ups</p>
          <p className="text-2xl font-bold text-navy">{cleanups.length}</p>
        </div>
        <div className="card text-center">
          <p className="text-xs text-gray-600">Pours</p>
          <p className="text-2xl font-bold text-navy">{pours.length}</p>
        </div>
        <div className="card text-center">
          <p className="text-xs text-gray-600">Total Fine Gold</p>
          <p className="text-xl font-bold text-gold">{totalFineGold.toFixed(1)}g</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 bg-gray-100 rounded-xl p-1">
        {tabs.map(t => (
          <button key={t.key} onClick={() => setTab(t.key)}
            className={`flex-1 py-2 text-sm font-semibold rounded-xl transition-colors ${
              tab === t.key ? 'bg-navy text-white' : 'text-gray-600'
            }`}>{t.label}</button>
        ))}
      </div>

      {canWrite && <button onClick={openNew} className="btn-gold w-full gap-2">
        <Plus size={18} /> New {tab === 'cleanup' ? 'Clean-Up Log' : tab === 'pour' ? 'Pour Record' : 'Chain of Custody'}
      </button>}

      {/* Records */}
      {tab === 'cleanup' && (
        <GoldRecordCard title="Sluice Clean-Up Log" items={cleanups} fields={[
          { key: 'date', label: 'Date' },
          { key: 'shift', label: 'Shift' },
          { key: 'sluice_cleaned_by', label: 'Cleaned By' },
          { key: 'concentrate_weight_kg', label: 'Concentrate', suffix: 'kg', highlight: true },
          { key: 'witness_1', label: 'Witness 1' },
          { key: 'witness_2', label: 'Witness 2' }
        ]} />
      )}

      {tab === 'pour' && (
        <GoldRecordCard title="Pour Records" items={pours} fields={[
          { key: 'date', label: 'Date' },
          { key: 'gross_weight_g', label: 'Gross Weight', suffix: 'g' },
          { key: 'fine_gold_estimate_g', label: 'Fine Gold Est.', suffix: 'g', highlight: true },
          { key: 'supervisor_present', label: 'Supervisor' },
          { key: 'witness_present', label: 'Witness' }
        ]} />
      )}

      {tab === 'custody' && (
        <GoldRecordCard title="Chain of Custody" items={custody} fields={[
          { key: 'date', label: 'Date' },
          { key: 'transfer_type', label: 'Transfer Type' },
          { key: 'weight_g', label: 'Weight', suffix: 'g', highlight: true },
          { key: 'recipient_name', label: 'Recipient' },
          { key: 'receipt_reference', label: 'Receipt Ref.' },
          { key: 'handed_over_by', label: 'Handed Over By' }
        ]} />
      )}

      {/* Submit Modal — Gold Room: No draft saves, all fields mandatory */}
      <Modal open={modal} onClose={() => setModal(false)} size="md"
        title={tab === 'cleanup' ? '🔒 Sluice Clean-Up Log' : tab === 'pour' ? '🔒 Pour Record' : '🔒 Chain of Custody'}>
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 mb-4">
          <p className="text-xs font-semibold text-amber-700">
            All fields mandatory. Record is locked on submission — no drafts.
          </p>
        </div>
        <div className="space-y-4">
          {tab === 'cleanup' && <>
            <div className="grid grid-cols-2 gap-3">
              <Input label="Date" type="date" value={form.date ?? ''} error={errors.date} onChange={set('date')} required />
              <Select label="Shift" value={form.shift || 'Day'} onChange={set('shift')} options={SHIFT_TYPES} required />
            </div>
            <Select label="Goldroom person" value={form.sluice_cleaned_by ?? ''} error={errors.sluice_cleaned_by} onChange={set('sluice_cleaned_by')}
              options={supervisors} placeholder="Select…" required />
            <Select label="Witness 1" value={form.witness_1 ?? ''} error={errors.witness_1} onChange={set('witness_1')}
              options={supervisors} placeholder="Select…" required />
            <Select label="Witness 2" value={form.witness_2 ?? ''} error={errors.witness_2} onChange={set('witness_2')}
              options={supervisors} placeholder="Select…" required />
            <NumberInput label="Concentrate Weight" suffix="kg" value={form.concentrate_weight_kg ?? ''} error={errors.concentrate_weight_kg}
              onChange={set('concentrate_weight_kg')} step="0.01" required />
            <Input label="Notes" value={form.notes ?? ''} error={errors.notes} onChange={set('notes')} placeholder="Any observations" />
          </>}

          {tab === 'pour' && <>
            <div className="grid grid-cols-2 gap-3">
              <NumberInput label="Gross Weight" suffix="g" value={form.gross_weight_g ?? ''} error={errors.gross_weight_g} onChange={set('gross_weight_g')} step="0.01" required />
              <NumberInput label="Fine Gold Est." suffix="g" value={form.fine_gold_estimate_g ?? ''} error={errors.fine_gold_estimate_g} onChange={set('fine_gold_estimate_g')} step="0.01" required />
            </div>
            <Input label="Date of Pour" type="date" value={form.pour_date ?? ''} error={errors.pour_date} onChange={set('pour_date')} required />
            <Select label="Supervisor Present" value={form.supervisor_present ?? ''} error={errors.supervisor_present} onChange={set('supervisor_present')}
              options={supervisors} placeholder="Select…" required />
            <Select label="Witness Present" value={form.witness_present ?? ''} error={errors.witness_present} onChange={set('witness_present')}
              options={supervisors} placeholder="Select…" required />
            <Input label="Notes" value={form.notes ?? ''} error={errors.notes} onChange={set('notes')} placeholder="Any observations" />
          </>}

          {tab === 'custody' && <>
            <Input label="Date" type="date" value={form.date ?? ''} error={errors.date} onChange={set('date')} required />
            <Select label="Transfer Type" value={form.transfer_type ?? ''} error={errors.transfer_type} onChange={set('transfer_type')}
              options={TRANSFER_TYPES} required />
            <NumberInput label="Weight" suffix="g" value={form.weight_g ?? ''} error={errors.weight_g} onChange={set('weight_g')} step="0.01" required />
            <Input label="Recipient Name" value={form.recipient_name ?? ''} error={errors.recipient_name} onChange={set('recipient_name')} required />
            <Input label="Receipt Reference" value={form.receipt_reference ?? ''} error={errors.receipt_reference} onChange={set('receipt_reference')} required />
            <div className="grid grid-cols-2 gap-3">
              <Select label="Handed Over By" value={form.handed_over_by ?? ''} error={errors.handed_over_by} onChange={set('handed_over_by')}
                options={supervisors} placeholder="Select…" required />
              <Input label="Received By (signature)" value={form.received_by ?? ''} error={errors.received_by} onChange={set('received_by')} required />
            </div>
          </>}

          {errors.form && <p role="alert" className="text-sm text-red-700 bg-red-50 rounded-xl px-3 py-2">{errors.form}</p>}
          <div className="bg-red-50 border border-red-200 rounded-xl px-3 py-2">
            <p className="text-xs text-red-700 font-medium">
              ⚠ This record will be permanently locked upon submission and cannot be edited.
            </p>
          </div>
          <div className="flex gap-3 pt-1">
            <button onClick={() => setModal(false)} className="btn-outline flex-1">Cancel</button>
            <button onClick={handleSubmit} disabled={saving} className="btn-gold flex-1 font-bold">
              {saving ? 'Submitting…' : '🔒 Submit & Lock'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
