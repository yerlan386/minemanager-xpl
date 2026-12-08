import { useState, useEffect, useCallback } from 'react'
import { UserPlus, Shield, Mail, KeyRound, Pencil } from 'lucide-react'
import { format, parseISO } from 'date-fns'
import { supabase, dbSelect } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { APP_ROLES } from '../../lib/roles'
import { logEvent } from '../../lib/audit'
import { Select, Input } from '../../components/ui/FormField'
import { Badge } from '../../components/ui/Badge'
import { Modal } from '../../components/ui/Modal'
import { LoadingRecords, LoadError, SuccessBanner } from '../../components/ui/States'
import { friendlyError } from '../../lib/validate'

const roleColor = { Manager: 'navy', Engineer: 'blue', HR: 'purple', Finance: 'green', Goldroom: 'gold', HSE: 'amber' }
const EMPTY = { id: null, name: '', email: '', role: '', employee_id: '', active: true }

// Only the Manager reaches this screen, and the server checks it again on every call
// (admin_list_users / admin_create_user / admin_update_user / admin_set_password).
export default function UserManagement() {
  const { user: me } = useAuth()
  const [users, setUsers] = useState(null)
  const [loadErr, setLoadErr] = useState('')
  const [staff, setStaff] = useState([])
  const [form, setForm] = useState(null)        // add / edit dialog
  const [pwFor, setPwFor] = useState(null)      // set temporary password dialog
  const [tempPw, setTempPw] = useState('')
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const [success, setSuccess] = useState('')

  const load = useCallback(async () => {
    setLoadErr('')
    const { data, error } = await supabase.rpc('admin_list_users')
    if (error) { setLoadErr(friendlyError(error)); setUsers([]); return }
    setUsers(data || [])
    const { data: emps } = await dbSelect('staff_directory')
    setStaff((emps || []).filter(e => (e.status ?? 'Active') !== 'Inactive').sort((a, b) => a.name.localeCompare(b.name)))
  }, [])
  useEffect(() => { load() }, [load])

  function flash(msg) { setSuccess(msg); setTimeout(() => setSuccess(''), 5000) }
  const set = f => e => setForm(p => ({ ...p, [f]: e.target.value }))

  async function sendResetLink(u) {
    const { error } = await supabase.auth.resetPasswordForEmail(u.email, { redirectTo: `${window.location.origin}/reset-password` })
    if (error) { flash(''); setLoadErr('Could not send the link: ' + friendlyError(error)); return false }
    logEvent('reset_link_sent', { user_id: u.id, email: u.email })
    return true
  }

  async function save() {
    const errs = {}
    if (!form.name.trim()) errs.name = 'Full name is required.'
    if (!form.id && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email.trim())) errs.email = 'Enter a valid email address.'
    if (!APP_ROLES.includes(form.role)) errs.role = 'Pick one of the six roles.'
    if (form.id === me.id && (form.role !== 'Manager' || !form.active)) errs.role = 'You cannot switch off or demote your own account.'
    setErrors(errs)
    if (Object.keys(errs).length) return
    setSaving(true)
    if (form.id) {
      const { error } = await supabase.rpc('admin_update_user', {
        p_id: form.id, p_name: form.name.trim(), p_role: form.role, p_active: form.active, p_employee_id: form.employee_id || null
      })
      setSaving(false)
      if (error) { setErrors({ form: friendlyError(error) }); return }
      flash(form.active ? `Saved ${form.name}.` : `${form.name} is switched off. Their sign-in stopped working now; past entries stay in history.`)
    } else {
      const { data: id, error } = await supabase.rpc('admin_create_user', {
        p_email: form.email.trim(), p_name: form.name.trim(), p_role: form.role, p_employee_id: form.employee_id || null
      })
      if (error) { setSaving(false); setErrors({ form: friendlyError(error) }); return }
      const sent = await sendResetLink({ id, email: form.email.trim().toLowerCase() })
      setSaving(false)
      flash(sent ? `Added ${form.name} as ${form.role}. A link to set their own password was sent to ${form.email.trim()}.`
                 : `Added ${form.name} as ${form.role}. The set-password email could not be sent; use "Set temporary password".`)
    }
    setForm(null)
    load()
  }

  async function setPassword() {
    if (tempPw.length < 8) { setErrors({ pw: 'Password must be at least 8 characters.' }); return }
    setSaving(true)
    const { error } = await supabase.rpc('admin_set_password', { p_id: pwFor.id, p_password: tempPw })
    setSaving(false)
    if (error) { setErrors({ pw: friendlyError(error) }); return }
    flash(`Temporary password set for ${pwFor.name}. Tell them in person and ask them to change it after signing in.`)
    setPwFor(null); setTempPw('')
  }

  const staffName = id => staff.find(s => s.id === id)?.name

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-navy">User management</h1>
          <p className="text-xs text-gray-600 mt-0.5">Six roles: {APP_ROLES.join(', ')}</p>
        </div>
        <button onClick={() => { setErrors({}); setForm({ ...EMPTY }) }} className="btn-primary gap-2 text-sm shrink-0">
          <UserPlus size={16} /> Add user
        </button>
      </div>

      <SuccessBanner>{success}</SuccessBanner>
      {loadErr && <LoadError message={loadErr} onRetry={load} />}

      {users === null ? <LoadingRecords /> : users.length === 0 && !loadErr ? (
        <div className="card text-center py-10">
          <Shield size={32} className="text-gray-400 mx-auto mb-3" />
          <p className="text-gray-700 font-semibold">No user accounts yet</p>
          <p className="text-xs text-gray-600 mt-1 mb-4">Add a user so they can sign in.</p>
          <button onClick={() => setForm({ ...EMPTY })} className="btn-primary text-sm">Add user</button>
        </div>
      ) : (
        <div className="space-y-2">
          {users.map(u => (
            <div key={u.id} className={`card flex flex-wrap items-center justify-between gap-3 ${u.active ? '' : 'opacity-60'}`}>
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-navy text-white flex items-center justify-center font-bold text-sm shrink-0">
                  {(u.name || '?').charAt(0).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <p className="font-bold text-navy text-sm truncate">{u.name}{u.id === me.id && <span className="text-gray-500 font-normal"> (you)</span>}</p>
                  <p className="text-xs text-gray-600 truncate">{u.email}</p>
                  <p className="text-[11px] text-gray-500">
                    {u.employee_id && staffName(u.employee_id) ? `Staff: ${staffName(u.employee_id)} · ` : ''}
                    {u.last_sign_in_at ? `Last sign-in ${format(parseISO(u.last_sign_in_at), 'd MMM yyyy HH:mm')}` : 'Never signed in'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                {!u.active && <Badge color="gray">Switched off</Badge>}
                {u.locked_until && <Badge color="red">Locked</Badge>}
                <Badge color={roleColor[u.role] || 'gray'}>{u.role}</Badge>
                <button onClick={() => { setErrors({}); setForm({ id: u.id, name: u.name, email: u.email, role: u.role, employee_id: u.employee_id || '', active: u.active }) }}
                  title="Edit role or switch off" className="p-2.5 rounded-xl hover:bg-gray-100 text-gray-600 hover:text-navy">
                  <Pencil size={16} />
                </button>
                <button onClick={async () => { if (await sendResetLink(u)) flash(`Reset link sent to ${u.email}.`) }}
                  title="Send password reset link" className="p-2.5 rounded-xl hover:bg-gray-100 text-gray-600 hover:text-navy">
                  <Mail size={16} />
                </button>
                <button onClick={() => { setErrors({}); setTempPw(''); setPwFor(u) }}
                  title="Set temporary password" className="p-2.5 rounded-xl hover:bg-gray-100 text-gray-600 hover:text-navy">
                  <KeyRound size={16} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal open={!!form} onClose={() => setForm(null)} title={form?.id ? 'Edit user' : 'Add user'}>
        {form && (
          <div className="space-y-4">
            <Input label="Full name" value={form.name} onChange={set('name')} required error={errors.name} />
            {form.id ? (
              <div><p className="form-label">Email</p><p className="text-sm text-gray-700">{form.email}</p></div>
            ) : (
              <Input label="Email" type="email" value={form.email} onChange={set('email')} placeholder="name@celestium.zw" required error={errors.email}
                hint="They get a link at this address to set their own password." />
            )}
            <Select label="Role" value={form.role} onChange={set('role')} options={APP_ROLES} placeholder="Pick a role…" required error={errors.role} />
            <Select label="Staff record (optional)" value={form.employee_id} onChange={set('employee_id')}
              options={staff.map(s => ({ value: s.id, label: `${s.name}${s.role ? ' · ' + s.role : ''}` }))} placeholder="Not linked" />
            {form.id && (
              <label className="flex items-center gap-3 p-3 rounded-xl border border-gray-200">
                <input type="checkbox" className="w-5 h-5 rounded" checked={form.active}
                  onChange={e => setForm(p => ({ ...p, active: e.target.checked }))} />
                <span className="text-sm font-medium text-gray-800">Active (can sign in)</span>
              </label>
            )}
            {errors.form && <p role="alert" className="text-sm text-red-700 bg-red-50 rounded-xl px-3 py-2">{errors.form}</p>}
            <div className="flex gap-3 pt-2">
              <button onClick={() => setForm(null)} className="btn-outline flex-1">Cancel</button>
              <button onClick={save} disabled={saving} className="btn-primary flex-1">{saving ? 'Saving…' : form.id ? 'Save' : 'Add user'}</button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={!!pwFor} onClose={() => setPwFor(null)} title="Set temporary password">
        {pwFor && (
          <div className="space-y-4">
            <p className="text-sm text-gray-700">For <strong>{pwFor.name}</strong> ({pwFor.email}). Their other sessions are signed out. Tell them the password in person; they should change it after signing in.</p>
            <Input label="Temporary password" type="text" value={tempPw} onChange={e => setTempPw(e.target.value)} error={errors.pw} autoComplete="off" />
            <div className="flex gap-3 pt-2">
              <button onClick={() => setPwFor(null)} className="btn-outline flex-1">Cancel</button>
              <button onClick={setPassword} disabled={saving} className="btn-primary flex-1">{saving ? 'Saving…' : 'Set password'}</button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
