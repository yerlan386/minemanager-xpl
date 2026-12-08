import { useEffect, useState } from 'react'
import { format, subMonths } from 'date-fns'
import { Scale, Download } from 'lucide-react'
import { goldRpc, g } from '../../lib/gold'
import { exportCsv } from '../../lib/exportCsv'
import { VoiceTextarea } from '../../components/ui/FormField'
import { LoadingRecords, SuccessBanner } from '../../components/ui/States'
import { useGoldRows, useGoldWriter, Row, StatusPill, ErrorBox } from './common'

const monthOptions = () => Array.from({ length: 12 }, (_, i) => format(subMonths(new Date(), i), 'yyyy-MM-01'))

export function Reconciliation() {
  const { user } = useGoldWriter()
  const [month, setMonth] = useState(monthOptions()[0])
  const [rec, setRec] = useState(null)
  const [text, setText] = useState(''); const [err, setErr] = useState(''); const [ok, setOk] = useState('')
  const all = useGoldRows('gold_reconciliations', { order: 'month' })

  async function load() {
    setErr(''); setRec(null)
    try { const r = await goldRpc('gold_reconcile', { p_month: month }); setRec(r); setText(r.explanation || '') } catch (e) { setErr(e.message); setRec(false) }
  }
  useEffect(() => { load() }, [month]) // eslint-disable-line react-hooks/exhaustive-deps

  async function explain() {
    try { await goldRpc('gold_recon_explain', { p_id: rec.id, p_text: text }); setOk('Explanation saved. Signatures were reset.'); load(); all.reload() } catch (e) { setErr(e.message) }
  }
  async function sign() {
    try { const r = await goldRpc('gold_recon_sign', { p_id: rec.id }); setRec(r); setOk(r.status === 'Closed' ? 'Reconciliation closed.' : 'Signed.'); all.reload() } catch (e) { setErr(e.message) }
  }

  const role = user?.role
  const canSign = rec && rec.status === 'Open' && (
    (role === 'Goldroom' && !rec.goldroom_signed_by) || (role === 'Finance' && !rec.finance_signed_by) ||
    (role === 'Manager' && rec.goldroom_signed_by && rec.finance_signed_by && !rec.manager_approved_by))
  const unexplained = rec && Number(rec.difference_g) !== 0 && !rec.explanation

  return (
    <div className="space-y-4">
      <div className="card flex items-end gap-3">
        <div className="flex-1"><label htmlFor="r-m" className="form-label">Month</label>
          <select id="r-m" className="form-select" value={month} onChange={e => setMonth(e.target.value)}>
            {monthOptions().map(m => <option key={m} value={m}>{format(new Date(m), 'MMMM yyyy')}</option>)}</select></div>
        <button className="btn-outline gap-1.5 px-3" disabled={!(all.rows || []).length} onClick={() => exportCsv('gold-reconciliations', [
          { key: 'month', label: 'Month' }, { key: 'opening_g', label: 'Opening (g)' }, { key: 'recovered_g', label: 'Recovered (g)' },
          { key: 'sold_g', label: 'Sold (g)' }, { key: 'closing_g', label: 'Closing safe (g)' }, { key: 'in_transit_g', label: 'In transit (g)' },
          { key: 'losses_g', label: 'Approved losses (g)' }, { key: 'difference_g', label: 'Difference (g)' }, { key: 'explanation', label: 'Explanation' },
          { key: 'goldroom_signed_by', label: 'Goldroom signed' }, { key: 'finance_signed_by', label: 'Finance signed' },
          { key: 'manager_approved_by', label: 'Manager approved' }, { key: 'status', label: 'Status' }], all.rows)}><Download size={16} /> Export</button>
      </div>
      <SuccessBanner>{ok}</SuccessBanner>
      <ErrorBox>{err}</ErrorBox>
      {rec === null ? <LoadingRecords /> : rec && (
        <>
          <div className="card">
            <div className="flex items-center gap-2 mb-2"><Scale size={18} className="text-gold" /><h3 className="font-bold text-navy flex-1">Metal balance</h3><StatusPill status={rec.status} /></div>
            <p className="text-xs text-gray-600 mb-2">Recovered + opening safe stock = sold + closing safe stock + in transit + approved losses. Every figure is calculated.</p>
            <Row label="Opening safe stock">{g(rec.opening_g)}</Row>
            <Row label="Gold recovered (clean-ups)">{g(rec.recovered_g)}</Row>
            <Row label="Gold sold">{g(rec.sold_g)}</Row>
            <Row label="Closing safe stock">{g(rec.closing_g)}</Row>
            <Row label="In transit or with buyer">{g(rec.in_transit_g)}</Row>
            <Row label="Approved losses and adjustments">{g(rec.losses_g)}</Row>
            <Row label="Difference" strong><span className={Number(rec.difference_g) !== 0 ? 'text-red-700' : 'text-green-700'}>{g(rec.difference_g)}</span></Row>
          </div>
          {rec.status === 'Open' && Number(rec.difference_g) !== 0 && (
            <div className="card space-y-2">
              <VoiceTextarea label="Explain the difference" required value={text} onChange={e => setText(e.target.value)} error={unexplained ? 'The difference must be explained before anyone signs.' : ''} />
              <button onClick={explain} disabled={!text.trim()} className="btn-outline">Save explanation</button>
            </div>
          )}
          {rec.status === 'Closed' && rec.explanation && <div className="card text-sm"><strong>Explanation:</strong> {rec.explanation}</div>}
          <div className="card">
            <Row label="Goldroom">{rec.goldroom_signed_by ? `${rec.goldroom_signed_by} · ${new Date(rec.goldroom_signed_at).toLocaleString()}` : 'Not signed'}</Row>
            <Row label="Finance">{rec.finance_signed_by ? `${rec.finance_signed_by} · ${new Date(rec.finance_signed_at).toLocaleString()}` : 'Not signed'}</Row>
            <Row label="Manager approval">{rec.manager_approved_by ? `${rec.manager_approved_by} · ${new Date(rec.manager_approved_at).toLocaleString()}`
              : Number(rec.losses_g) === 0 && Number(rec.difference_g) === 0 ? 'Not needed (no loss or adjustment)' : 'Needed for losses or adjustments'}</Row>
            {canSign && <button onClick={sign} disabled={unexplained} className="btn-primary w-full mt-3">{role === 'Manager' ? 'Approve' : `Sign as ${role}`}</button>}
          </div>
        </>
      )}
    </div>
  )
}
