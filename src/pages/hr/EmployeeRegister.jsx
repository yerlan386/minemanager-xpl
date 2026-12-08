import { useState, useEffect } from 'react'
import { Plus, Search, ChevronRight, Lock } from 'lucide-react'
import { useLocalData } from '../../hooks/useLocalData'
import { useAuth } from '../../context/AuthContext'
import { can, seesPay } from '../../lib/roles'
import { Input, Select, NumberInput } from '../../components/ui/FormField'
import { StatusBadge, Badge } from '../../components/ui/Badge'
import { Modal } from '../../components/ui/Modal'
import { JOB_TITLES, DEPARTMENTS } from '../../data/employees'
import { LoadingRecords } from '../../components/ui/States'
import { rules, check, friendlyError } from '../../lib/validate'
import { EMPLOYMENT_TYPES, EMPLOYEE_STATUSES } from '../../data/constants'
import { format } from 'date-fns'
import { PhotoField } from '../../components/ui/PhotoField'

const EMPTY = {
  name: '', role: '', department: '', reportsTo: '',
  employmentType: 'Monthly', startDate: format(new Date(), 'yyyy-MM-dd'),
  endDate: '', monthlyRate: '', status: 'Active',
  phone: '', idNumber: '', idDocument: [], contractType: '', bankDetails: '', mobileMoney: '',
  emergencyContact: '', emergencyPhone: '', photo: [], medicalNotes: '', crew: '',
  isContractor: false, company: '', shiftManager: false, goldroomCover: false
}
const CONTRACT_TYPES = ['Permanent', 'Fixed term', 'Casual', 'Contractor']
const arr = v => (v ? [v] : [])

export default function EmployeeRegister() {
  const { user } = useAuth()
  const canOnboard = can(user, 'onboard')
  const { rows: employees, upsert, loading } = useLocalData('employees')
  const [errors, setErrors] = useState({})
  const [search, setSearch] = useState('')
  const [modal, setModal] = useState(false)
  const [form, setForm] = useState(EMPTY)
  const [editId, setEditId] = useState(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')

  const filtered = employees.filter(e =>
    e.name?.toLowerCase().includes(search.toLowerCase()) ||
    e.role?.toLowerCase().includes(search.toLowerCase())
  )

  function openNew() { setForm(EMPTY); setEditId(null); setModal(true) }
  function openEdit(emp) {
    // Normalise snake_case (Supabase) → camelCase (form) so fields populate correctly
    setForm({
      name:           emp.name           || '',
      role:           emp.role           || '',
      department:     emp.department     || '',
      reportsTo:      emp.reportsTo      ?? emp.reports_to        ?? '',
      employmentType: emp.employmentType ?? emp.employment_type   ?? 'Monthly',
      startDate:      emp.startDate      ?? emp.start_date        ?? '',
      endDate:        emp.endDate        ?? emp.end_date          ?? '',
      monthlyRate:    emp.monthlyRate    ?? emp.monthly_rate      ?? '',
      status:         emp.status         || 'Active',
      phone: emp.phone || '', idNumber: emp.id_number || '', idDocument: arr(emp.id_document),
      contractType: emp.contract_type || '', bankDetails: emp.bank_details || '', mobileMoney: emp.mobile_money || '',
      emergencyContact: emp.emergency_contact || '', emergencyPhone: emp.emergency_phone || '',
      photo: arr(emp.photo), medicalNotes: emp.medical_notes || '', crew: emp.crew || '',
      isContractor: !!emp.is_contractor, company: emp.company || '',
      shiftManager: !!emp.shift_manager, goldroomCover: !!emp.goldroom_cover,
    })
    setEditId(emp.id)
    setModal(true)
  }
  function set(f) { return e => setForm(p => ({ ...p, [f]: e.target.value })) }
  function tick(f) { return e => setForm(p => ({ ...p, [f]: e.target.checked })) }

  async function handleSave() {
    const errs = check(form, {
      name: [rules.required('Full name')],
      role: [rules.required('Job title')],
      monthlyRate: [rules.nonNegative('Pay rate')],
      endDate: [(v, r) => v && r.startDate && v < r.startDate ? 'End date must be on or after the start date.' : null],
      company: [(v, r) => r.isContractor && !String(v || '').trim() ? 'Give the contractor company.' : null],
    })
    setErrors(errs)
    if (Object.keys(errs).length) return
    setSaving(true)
    setSaveError('')
    try {
      // Map camelCase form → snake_case DB columns explicitly (no unknown keys)
      await upsert({
        id:               editId || crypto.randomUUID(),
        name:             form.name,
        role:             form.role,
        department:       form.department       || null,
        reports_to:       form.reportsTo        || null,
        employment_type:  form.employmentType   || 'Monthly',
        start_date:       form.startDate        || null,
        end_date:         form.endDate          || null,
        monthly_rate:     parseFloat(form.monthlyRate) || 0,
        status:           form.status           || 'Active',
        phone: form.phone || null, id_number: form.idNumber || null, id_document: form.idDocument[0] || null,
        contract_type: form.contractType || null, bank_details: form.bankDetails || null, mobile_money: form.mobileMoney || null,
        emergency_contact: form.emergencyContact || null, emergency_phone: form.emergencyPhone || null,
        photo: form.photo[0] || null, medical_notes: form.medicalNotes || null, crew: form.crew || null,
        is_contractor: !!form.isContractor, company: form.company || null,
        shift_manager: !!form.shiftManager, goldroom_cover: !!form.goldroomCover,
      })
      setModal(false)
    } catch (err) {
      setSaveError(friendlyError(err) || 'Save failed. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  const statusColor = { Active: 'green', Inactive: 'gray', Outsourced: 'blue' }

  return (
    <div className="space-y-4">
      <div className="flex gap-3">
        <div className="relative flex-1">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input className="form-input pl-9 py-2.5 text-sm" placeholder="Search employees…"
            value={search} onChange={e => setSearch(e.target.value)} />
        </div>
        {canOnboard ? (
          <button onClick={openNew} className="btn-primary px-4 py-2.5 gap-1.5 text-sm">
            <Plus size={16} /> Add
          </button>
        ) : (
          <div className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-gray-100 text-gray-400 text-xs font-semibold">
            <Lock size={14} /> HR adds staff
          </div>
        )}
      </div>

      {loading ? <LoadingRecords /> : filtered.length === 0 ? (
        <div className="card text-center py-8">
          <p className="font-semibold text-gray-800">{employees.length === 0 ? 'No staff in the register yet' : 'No staff match this search'}</p>
          {canOnboard && employees.length === 0 && <button onClick={openNew} className="btn-primary mt-4 text-sm">Add employee</button>}
        </div>
      ) : (
      <div className="space-y-2">
        {filtered.map(emp => (
          <button key={emp.id} onClick={() => openEdit(emp)}
            className="card w-full text-left flex items-center justify-between gap-3 hover:shadow-md transition-shadow">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-navy text-white flex items-center justify-center font-bold text-sm shrink-0">
                {emp.name?.charAt(0).toUpperCase()}
              </div>
              <div>
                <p className="font-semibold text-navy text-sm">{emp.name}</p>
                <p className="text-xs text-gray-500">{emp.role} · {emp.department}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Badge color={statusColor[emp.status] || 'gray'}>{emp.status}</Badge>
              {seesPay(user) && (emp.monthly_rate ?? emp.monthlyRate) > 0 && <span className="text-xs text-gray-600 hidden sm:block">${emp.monthly_rate ?? emp.monthlyRate}/mo</span>}
              <ChevronRight size={16} className="text-gray-500" />
            </div>
          </button>
        ))}
      </div>
      )}

      <Modal open={modal} onClose={() => { setModal(false); setSaveError('') }} title={editId ? 'Edit Employee' : 'Add Employee'}>
        <div className="space-y-4">
          <Input label="Full name" value={form.name} onChange={set('name')} required placeholder="Full name" error={errors.name} />
          <Input label="Job title" value={form.role} onChange={set('role')} list="job-titles" required error={errors.role}
            placeholder="e.g. Plant Operator" hint="Job title only. App access (one of six roles) is set in User management." />
          <datalist id="job-titles">{JOB_TITLES.map(t => <option key={t} value={t} />)}</datalist>
          <Select label="Department" value={form.department} onChange={set('department')} options={DEPARTMENTS} placeholder="Select department…" required />
          <Select label="Reports To" value={form.reportsTo} onChange={set('reportsTo')}
            options={employees.map(e => ({ value: e.id, label: e.name }))} placeholder="Select manager…" />
          <div className="grid grid-cols-2 gap-4">
            <Select label="Employment Type" value={form.employmentType} onChange={set('employmentType')} options={EMPLOYMENT_TYPES} />
            <Select label="Status" value={form.status} onChange={set('status')} options={EMPLOYEE_STATUSES} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Input label="Start Date" type="date" value={form.startDate} onChange={set('startDate')} />
            <Input label="End Date" type="date" value={form.endDate} onChange={set('endDate')} error={errors.endDate} />
          </div>
          {seesPay(user) && <NumberInput
            label={form.employmentType === 'Hourly' ? 'Hourly Rate (USD/hr)' : 'Monthly Salary (USD)'}
            prefix="$"
            value={form.monthlyRate}
            onChange={set('monthlyRate')}
            placeholder="0.00"
            step="0.01"
            min="0"
            error={errors.monthlyRate}
            hint={form.employmentType === 'Hourly' ? 'Used for hourly payroll calculations' : 'Covers 25 working days + 5 leave days'}
          />}
          <div className="grid grid-cols-2 gap-4">
            <Select label="Contract type" value={form.contractType} onChange={set('contractType')} options={CONTRACT_TYPES} placeholder="Select…" />
            <Input label="Crew" value={form.crew} onChange={set('crew')} placeholder="e.g. A, B, Day" />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Input label="Phone" type="tel" value={form.phone} onChange={set('phone')} />
            <Input label="ID number" value={form.idNumber} onChange={set('idNumber')} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Input label="Emergency contact" value={form.emergencyContact} onChange={set('emergencyContact')} />
            <Input label="Emergency phone" type="tel" value={form.emergencyPhone} onChange={set('emergencyPhone')} />
          </div>
          {seesPay(user) && <div className="grid grid-cols-2 gap-4">
            <Input label="Bank details" value={form.bankDetails} onChange={set('bankDetails')} placeholder="Bank, branch, account" />
            <Input label="Mobile money" value={form.mobileMoney} onChange={set('mobileMoney')} placeholder="e.g. EcoCash number" />
          </div>}
          {seesPay(user) && <Input label="Medical notes" value={form.medicalNotes} onChange={set('medicalNotes')} hint="Seen only by the Manager, HR and Finance." />}
          <div className="flex flex-wrap gap-4 text-sm">
            <label className="flex items-center gap-2"><input type="checkbox" checked={form.isContractor} onChange={tick('isContractor')} /> Contractor</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={form.shiftManager} onChange={tick('shiftManager')} /> Can manage a shift</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={form.goldroomCover} onChange={tick('goldroomCover')} /> Goldroom cover</label>
          </div>
          {form.isContractor && <Input label="Contractor company" required value={form.company} onChange={set('company')} error={errors.company} />}
          <div className="grid grid-cols-2 gap-4">
            <PhotoField label="Photo" folder="staff" bucket="ops-photos" paths={form.photo} onChange={p => setForm(x => ({ ...x, photo: p.slice(-1) }))} />
            <PhotoField label="ID document" folder="staff-id" bucket="ops-photos" paths={form.idDocument} onChange={p => setForm(x => ({ ...x, idDocument: p.slice(-1) }))} />
          </div>
          {saveError && (
            <div className="bg-red-50 border border-red-200 rounded-xl px-3 py-2 text-sm text-red-700 font-medium">
              {saveError}
            </div>
          )}
          <div className="flex gap-3 pt-2">
            <button onClick={() => { setModal(false); setSaveError('') }} className="btn-outline flex-1">Cancel</button>
            <button onClick={handleSave} disabled={saving || !canOnboard} className="btn-primary flex-1">
              {saving ? 'Saving…' : 'Save'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
