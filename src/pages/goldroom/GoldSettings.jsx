// Blocks (Manager/Engineer), expected grade (Manager), scales and calibration (Goldroom).
import { useState } from 'react'
import { differenceInDays, parseISO } from 'date-fns'
import { goldSave, goldUpdate } from '../../lib/gold'
import { today } from '../../lib/validate'
import { Input, NumberInput } from '../../components/ui/FormField'
import { LoadingRecords, SuccessBanner } from '../../components/ui/States'
import { useGoldRows, useGoldWriter, ErrorBox } from './common'

export function GoldSettings() {
  const { canWrite, isManager } = useGoldWriter()
  const blocks = useGoldRows('mine_blocks', { order: 'name', ascending: true })
  const grades = useGoldRows('mine_block_grades', { order: 'updated_at' })
  const scales = useGoldRows('gold_scales', { order: 'name', ascending: true })
  const [nb, setNb] = useState({ name: '', grade: '' }); const [ns, setNs] = useState({ name: '', last_calibrated: '' })
  const [err, setErr] = useState(''); const [ok, setOk] = useState('')
  const run = async (fn, msg) => { setErr(''); try { await fn(); setOk(msg); blocks.reload(); grades.reload(); scales.reload() } catch (e) { setErr(e.message) } }

  async function addBlock() {
    if (!nb.name.trim()) { setErr('Block name is required.'); return }
    if (nb.grade !== '' && Number(nb.grade) < 0) { setErr('Expected grade cannot be negative.'); return }
    run(async () => {
      const b = await goldSave('mine_blocks', { name: nb.name.trim() })
      if (nb.grade !== '') await goldSave('mine_block_grades', { block_id: b.id, expected_grade_g_m3: Number(nb.grade) })
      setNb({ name: '', grade: '' })
    }, 'Block added.')
  }
  async function setGrade(block, v) {
    if (v === '' || Number(v) < 0) { setErr('Expected grade must be zero or more.'); return }
    run(() => goldSave('mine_block_grades', { block_id: block.id, expected_grade_g_m3: Number(v), updated_at: new Date().toISOString() }), 'Expected grade saved.')
  }
  async function addScale() {
    if (!ns.name.trim()) { setErr('Scale name is required.'); return }
    if (ns.last_calibrated > today()) { setErr('Calibration date cannot be in the future.'); return }
    run(async () => { await goldSave('gold_scales', { name: ns.name.trim(), last_calibrated: ns.last_calibrated || null }); setNs({ name: '', last_calibrated: '' }) }, 'Scale added.')
  }

  if (blocks.rows === null || scales.rows === null) return <LoadingRecords />
  return (
    <div className="space-y-4">
      <SuccessBanner>{ok}</SuccessBanner><ErrorBox>{err}</ErrorBox>
      <div className="card space-y-3">
        <h3 className="font-bold text-navy">Blocks and expected grade</h3>
        <p className="text-xs text-gray-600">Expected grade is used for the clean-up variance. Only the Manager sets it. Geology (step 9) will add sampling.</p>
        <ul className="divide-y">{blocks.rows.map(b => {
          const gr = (grades.rows || []).find(x => x.block_id === b.id)
          return (
            <li key={b.id} className="py-2 flex items-center gap-3">
              <span className="flex-1 font-semibold">{b.name}</span>
              {isManager ? <form className="flex gap-2 items-center" onSubmit={e => { e.preventDefault(); setGrade(b, e.target.grade.value) }}>
                <input name="grade" type="number" min="0" step="0.0001" defaultValue={gr?.expected_grade_g_m3 ?? ''} className="form-input w-28" aria-label={`Expected grade for ${b.name}`} />
                <span className="text-sm text-gray-600">g/m³</span><button className="btn-outline py-1.5 px-3 text-sm">Save</button></form>
                : <span className="text-sm">{gr ? `${gr.expected_grade_g_m3} g/m³` : 'Grade not set'}</span>}
            </li>)
        })}</ul>
        {isManager && <div className="grid grid-cols-3 gap-2 items-end">
          <Input label="New block name" value={nb.name} onChange={e => setNb(p => ({ ...p, name: e.target.value }))} />
          <NumberInput label="Expected grade" suffix="g/m³" value={nb.grade} onChange={e => setNb(p => ({ ...p, grade: e.target.value }))} min="0" step="0.0001" />
          <button onClick={addBlock} className="btn-primary">Add block</button></div>}
      </div>
      <div className="card space-y-3">
        <h3 className="font-bold text-navy">Scales</h3>
        <ul className="divide-y">{scales.rows.map(s => {
          const overdue = !s.last_calibrated || differenceInDays(new Date(), parseISO(s.last_calibrated)) > 31
          return (
            <li key={s.id} className="py-2 flex items-center gap-3">
              <span className="flex-1 font-semibold">{s.name}</span>
              <span className={`text-sm ${overdue ? 'text-amber-800 font-semibold' : 'text-gray-700'}`}>{s.last_calibrated ? `checked ${s.last_calibrated}` : 'never checked'}{overdue ? ' · overdue' : ''}</span>
              {canWrite && <button onClick={() => run(() => goldUpdate('gold_scales', s.id, { last_calibrated: today() }), 'Calibration check recorded for today.')}
                className="btn-outline py-1.5 px-3 text-sm">Checked today</button>}
            </li>)
        })}</ul>
        {canWrite && <div className="grid grid-cols-3 gap-2 items-end">
          <Input label="New scale" value={ns.name} onChange={e => setNs(p => ({ ...p, name: e.target.value }))} />
          <Input label="Last calibration check" type="date" max={today()} value={ns.last_calibrated} onChange={e => setNs(p => ({ ...p, last_calibrated: e.target.value }))} />
          <button onClick={addScale} className="btn-primary">Add scale</button></div>}
      </div>
    </div>
  )
}
