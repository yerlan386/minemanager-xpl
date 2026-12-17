// Cash book: every money movement as one line, in the columns of the finance
// workbook (Expenses EMPL, Expenses Bank, Cash in). The CF Zimb statement is
// added up from these lines. Manager and Finance only (the server enforces it).
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Plus, ClipboardPaste, Pencil, Trash2 } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { friendlyError, today } from '../../lib/validate'
import { useRows } from '../../hooks/useRows'
import { useLang } from '../../i18n/LanguageContext'
import { Input, Select, NumberInput } from '../../components/ui/FormField'
import { Modal, ConfirmDialog } from '../../components/ui/Modal'
import { Badge } from '../../components/ui/Badge'
import { EmptyState } from '../../components/ui/EmptyState'
import { LoadingRecords, LoadError, SuccessBanner } from '../../components/ui/States'
import { ErrorBox, Table, Parts, num } from '../fleet/common'
import { usd } from './common'
import { useClosedMonth } from './period'
import { MonthPicker, thisYm } from './MonthPicker'
import { LEDGERS, ledgerOf, PROJECTS, buildTree, postable, loadTransactions, parsePaste, r2 } from './cashbook'
import { DateText } from '../../components/ui/DateText'
import { SummaryCards } from '../../components/ui/SummaryCards'

function online() { if (!navigator.onLine) throw new Error('The cash book needs a connection. Nothing was saved; try again when online.') }
async function insertLines(rows) {
  online()
  let added = 0
  for (let i = 0; i < rows.length; i += 200) {
    const { data, error } = await supabase.from('fin_transactions')
      .upsert(rows.slice(i, i + 200), { onConflict: 'import_ref', ignoreDuplicates: true }).select('id')
    if (error) throw new Error(friendlyError(error))
    added += (data || []).length
  }
  return added
}

const EMPTY = { ledger: 'employee', txn_date: today(), employee: '', description: '', project: 'Njeni', account_code: '', side: 'out', amount: '',
  receipt: '', notes: '', purpose_ru: '', category_ru: '', question: '', sender: '', fee_wallet: '', fee_transfer: '', is_correction: false }

export default function CashBook() {
  const { lang } = useLang()
  const accounts = useRows('fin_accounts', { order: 'sort', ascending: true })
  const holders = useRows('fin_holder_month', { order: 'period', ascending: true })
  const tree = useMemo(() => buildTree(accounts.rows || [], lang), [accounts.rows, lang])
  const [month, setMonth] = useState('')
  const [ledger, setLedger] = useState('all')
  const [holder, setHolder] = useState('')
  const [search, setSearch] = useState('')
  const [rows, setRows] = useState(null); const [loadErr, setLoadErr] = useState('')
  const [form, setForm] = useState(null); const [errs, setErrs] = useState({})
  const [paste, setPaste] = useState(null)
  const [del, setDel] = useState(null)
  const [err, setErr] = useState(''); const [ok, setOk] = useState('')

  // open on this month, where new lines go; "Last closed" is one tap away
  const closedYm = useClosedMonth()
  useEffect(() => { if (!month && closedYm) setMonth(thisYm()) }, [closedYm, month])

  const load = useCallback(async () => {
    if (!month) return
    setLoadErr('')
    try { setRows(await loadTransactions(month, month)) } catch (e) { setLoadErr(e.message); setRows([]) }
  }, [month])
  useEffect(() => { load() }, [load])
  const reloadAll = () => { load(); holders.reload() }

  // balances per holder for the month: opening = everything before the month
  const holderCards = useMemo(() => {
    const m = {}
    for (const h of holders.rows || []) {
      const ym = String(h.period).slice(0, 7); if (ym > month) continue
      const k = `${h.channel}|${h.holder}`
      m[k] ||= { channel: h.channel, holder: h.holder, opening: 0, cash_in: 0, cash_out: 0 }
      if (ym < month) m[k].opening = r2(m[k].opening + Number(h.cash_in) - Number(h.cash_out))
      else { m[k].cash_in = r2(m[k].cash_in + Number(h.cash_in)); m[k].cash_out = r2(m[k].cash_out + Number(h.cash_out)) }
    }
    return Object.values(m).map(x => ({ ...x, closing: r2(x.opening + x.cash_in - x.cash_out) }))
      .filter(x => x.opening || x.cash_in || x.cash_out)
      .sort((a, b) => (a.channel === b.channel ? a.holder.localeCompare(b.holder) : a.channel === 'cash' ? -1 : 1))
  }, [holders.rows, month])
  const holderNames = useMemo(() => [...new Set((holders.rows || []).filter(h => h.channel === 'cash').map(h => h.holder))].sort(), [holders.rows])

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase()
    return (rows || []).filter(t => (ledger === 'all' || t.ledger === ledger)
      && (!holder || (holder === 'Bank' ? t.channel === 'bank' : (t.employee || 'Unassigned') === holder && t.channel === 'cash'))
      && (!q || [t.description, t.notes, t.purpose_ru, t.category_ru, t.employee, tree.label(t.account_code)].some(s => (s || '').toLowerCase().includes(q))))
  }, [rows, ledger, holder, search, tree])
  // a running balance makes sense for one holder (or the bank) with every kind of line shown
  const running = holder && ledger === 'all' && !search.trim()
  const startBal = running ? (holderCards.find(c => (holder === 'Bank' ? c.channel === 'bank' : c.channel === 'cash' && c.holder === holder))?.opening || 0) : 0
  const tot = shown.reduce((s, t) => ({ cin: r2(s.cin + Number(t.cash_in)), cout: r2(s.cout + Number(t.cash_out)) }), { cin: 0, cout: 0 })

  function openNew(l = ledger === 'all' ? 'employee' : ledger) {
    setErrs({}); setErr(''); setOk('')
    setForm({ ...EMPTY, ledger: l, side: l === 'cash_in' ? 'in' : 'out', employee: holder && holder !== 'Bank' && holder !== 'Unassigned' ? holder : '',
      txn_date: month && month !== today().slice(0, 7) ? `${month}-01` : today() })
  }
  // "Add cash book line" on the Dashboard opens the form straight away (?new=1)
  const [params, setParams] = useSearchParams()
  useEffect(() => {
    if (params.get('new') && month) { openNew(); setParams({}, { replace: true }) }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params, month])
  function openEdit(t) {
    setErrs({}); setErr(''); setOk('')
    setForm({ ...EMPTY, ...Object.fromEntries(Object.entries(t).map(([k, v]) => [k, v ?? ''])), side: Number(t.cash_in) > 0 ? 'in' : 'out',
      amount: String(Number(t.cash_in) > 0 ? t.cash_in : t.cash_out), is_correction: !!t.is_correction })
  }
  const acc = form ? tree.byCode[form.account_code] : null
  const sideFixed = acc && !form.is_correction && (acc.kind === 'receipt' || acc.kind === 'opening' ? 'in' : acc.kind === 'expense' ? 'out' : null)

  async function save() {
    const f = form, e = {}
    const side = sideFixed || f.side
    if (!f.txn_date) e.txn_date = 'Date is required.'
    if (!f.account_code) e.account_code = 'Pick the budget item.'
    if (!f.description.trim()) e.description = 'Say what the money was for.'
    if (!(num(f.amount) > 0)) e.amount = 'Amount must be more than zero.'
    if (f.ledger === 'employee' && !f.employee.trim()) e.employee = 'Who holds or spent the cash?'
    setErrs(e); if (Object.keys(e).length) return
    const row = {
      ledger: f.ledger, channel: ledgerOf(f.ledger).channel, txn_date: f.txn_date, account_code: f.account_code,
      description: f.description.trim(), project: f.project.trim() || 'Njeni',
      cash_in: side === 'in' ? r2(num(f.amount)) : 0, cash_out: side === 'out' ? r2(num(f.amount)) : 0,
      employee: f.ledger === 'bank' ? null : (f.employee.trim() || null),
      receipt: f.ledger === 'employee' ? (f.receipt || null) : null,
      notes: f.notes.trim() || null, purpose_ru: f.purpose_ru.trim() || null, category_ru: f.category_ru.trim() || null, question: f.question.trim() || null,
      sender: f.ledger === 'cash_in' ? (f.sender.trim() || null) : null,
      fee_wallet: f.ledger === 'cash_in' ? num(f.fee_wallet) : null, fee_transfer: f.ledger === 'cash_in' ? num(f.fee_transfer) : null,
      is_correction: !!f.is_correction,
    }
    setErr(''); setOk('')
    try {
      online()
      if (f.id) {
        const { error } = await supabase.from('fin_transactions').update(row).eq('id', f.id)
        if (error) throw new Error(friendlyError(error))
        setOk('Line updated.')
      } else {
        const { error } = await supabase.from('fin_transactions').insert({ ...row, import_ref: `manual|${crypto.randomUUID()}` })
        if (error) throw new Error(friendlyError(error))
        setOk('Line saved.')
      }
      const ym = row.txn_date.slice(0, 7)
      setForm(null); if (ym !== month) setMonth(ym); else reloadAll()
    } catch (x) { setErr(x.message) }
  }
  async function remove(t) {
    setErr(''); setOk('')
    try {
      online()
      const { error } = await supabase.from('fin_transactions').delete().eq('id', t.id)
      if (error) throw new Error(friendlyError(error))
      setOk('Line deleted.'); reloadAll()
    } catch (x) { setErr(x.message) }
  }

  if (accounts.rows === null || holders.rows === null) return <LoadingRecords />
  if (accounts.err) return <LoadError message={accounts.err} onRetry={accounts.reload} />
  if (!accounts.rows.length) return <EmptyState title="The chart of accounts is not set up yet" description="Run supabase/finance_cashbook.sql in Supabase first." />

  const lbtn = v => `px-3 min-h-[44px] sm:min-h-[36px] text-sm font-semibold rounded-lg ${ledger === v ? 'bg-teal text-navy' : 'bg-white text-gray-700 border'}`
  let bal = startBal
  return (
    <div className="space-y-4">
      <SuccessBanner>{ok}</SuccessBanner><ErrorBox>{err}</ErrorBox>
      <div className="flex flex-wrap gap-2">
        <button className="btn-primary gap-1.5 flex-1 sm:flex-none" onClick={() => openNew()}><Plus size={18} /> Add line</button>
        <button className="btn-outline gap-1.5 text-sm" onClick={() => { setErr(''); setOk(''); setPaste({ ledger: ledger === 'all' ? 'employee' : ledger, employee: '', project: 'Njeni', skipShareholder: true, text: '', result: null, existing: 0 }) }}>
          <ClipboardPaste size={16} /> <span className="hidden sm:inline">Paste from spreadsheet</span><span className="sm:hidden">Paste</span></button>
      </div>
      <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-end gap-3">
        <div className="col-span-2 sm:col-span-1"><MonthPicker ym={month} setYm={setMonth} closedYm={closedYm} /></div>
        <Select label="Cash holder" placeholder="Everyone" options={[...holderNames, 'Bank']} value={holder} onChange={e => setHolder(e.target.value)} />
        <div className="col-span-2 sm:col-span-1"><Input label="Search" placeholder="Description, notes, item…" value={search} onChange={e => setSearch(e.target.value)} /></div>
      </div>

      {holderCards.length > 0 && <div className="flex gap-3 overflow-x-auto scrollbar-hide -mx-4 px-4 lg:mx-0 lg:px-0 sm:grid sm:grid-cols-3 lg:grid-cols-6" aria-label="Cash holders">
        {holderCards.map(c => {
          const key = c.channel === 'bank' ? 'Bank' : c.holder
          return (
            <button key={`${c.channel}${c.holder}`} onClick={() => setHolder(holder === key ? '' : key)} className={`card text-left p-3 shrink-0 w-44 sm:w-auto ${holder === key ? 'ring-2 ring-navy' : ''}`}>
              <p className="text-xs text-gray-600" data-no-translate={c.channel === 'cash' && c.holder !== 'Unassigned' ? '' : undefined}>{c.channel === 'bank' ? 'Bank' : c.holder}</p>
              <p className={`text-lg font-bold ${c.closing < 0 ? 'text-red-700' : 'text-navy'}`}>{usd(c.closing)}</p>
              <p className="text-xs text-gray-600">{`Opening ${usd(c.opening)} · in ${usd(c.cash_in)} · out ${usd(c.cash_out)}`}</p>
            </button>
          )
        })}
      </div>}

      <div className="flex flex-wrap gap-2">
        <button className={lbtn('all')} onClick={() => setLedger('all')}>All lines</button>
        {LEDGERS.map(l => <button key={l.value} className={lbtn(l.value)} onClick={() => setLedger(l.value)}>{l.label}</button>)}
      </div>

      {loadErr && <LoadError message={loadErr} onRetry={load} />}
      {rows !== null && shown.length > 0 && <SummaryCards items={[
        { label: 'Cash in', value: usd(tot.cin), sub: `${shown.length} lines` },
        { label: 'Cash out', value: usd(tot.cout) },
        { label: 'Net', value: usd(r2(tot.cin - tot.cout)) },
        running && { label: 'Balance at the end', value: usd(r2(startBal + tot.cin - tot.cout)), sub: `Opening ${usd(startBal)}` },
      ]} />}
      {rows === null ? <LoadingRecords /> : shown.length === 0
        ? <EmptyState title="No lines for this month" description="Add a line, or paste lines copied from the Expenses EMPL, Expenses Bank or Cash in sheet." />
        : <Table rows={shown} cardFoot={<Parts items={[<>{shown.length} <span>lines</span></>, <><span>Cash in</span> {usd(tot.cin)}</>, <><span>Cash out</span> {usd(tot.cout)}</>]} />}
            cards={t => ({ title: <span data-no-translate>{t.description}</span>, sub: <><DateText iso={t.txn_date} />{' · '}{t.channel === 'bank' ? <span>Bank</span> : <span data-no-translate>{t.employee || '—'}</span>}</>,
              value: Number(t.cash_in) ? `+${usd(t.cash_in)}` : usd(t.cash_out), valueClass: Number(t.cash_in) ? 'text-green-700' : 'text-navy',
              lines: [['Budget item', tree.label(t.account_code)], ['Receipt', t.receipt], ['Notes', t.notes]],
              action: <div className="flex flex-col">
                <button className="w-11 h-11 inline-flex items-center justify-center rounded hover:bg-gray-100" title="Edit line" aria-label="Edit line" onClick={() => openEdit(t)}><Pencil size={16} /></button>
                <button className="w-11 h-11 inline-flex items-center justify-center rounded hover:bg-red-50 text-red-700" title="Delete line" aria-label="Delete line" onClick={() => setDel(t)}><Trash2 size={16} /></button></div> })}
            exportName={`cash-book-${month}`} head={['Date', 'Sheet', 'Holder', 'Description', 'Budget item', { l: 'Cash in', r: 1 }, { l: 'Cash out', r: 1 },
            ...(running ? [{ l: 'Balance', r: 1 }] : []), 'Receipt', 'Notes', '']}
            foot={<tfoot><tr className="border-t font-bold"><td className="p-2" colSpan={5}>{`${shown.length} lines`}</td>
              <td className="p-2 text-right">{usd(tot.cin)}</td><td className="p-2 text-right">{usd(tot.cout)}</td>{running && <td className="p-2 text-right">{usd(r2(startBal + tot.cin - tot.cout))}</td>}<td colSpan={3} /></tr></tfoot>}>
            {running && <tr data-group="1" className="border-t bg-slate/60"><td className="p-2" colSpan={7}>Opening balance</td><td className="p-2 text-right font-semibold">{usd(startBal)}</td><td colSpan={3} /></tr>}
            {shown.map(t => {
              bal = r2(bal + Number(t.cash_in) - Number(t.cash_out))
              return (
                <tr key={t.id} className="border-t align-top">
                  <td className="p-2 whitespace-nowrap"><DateText iso={t.txn_date} />{t.is_correction && <Badge color="gray" className="ml-1">Correction</Badge>}</td>
                  <td className="p-2 text-xs">{ledgerOf(t.ledger).label}</td>
                  <td className="p-2" data-no-translate>{t.channel === 'bank' ? '' : (t.employee || '—')}</td>
                  <td className="p-2 max-w-[22rem]"><p data-no-translate>{t.description}</p>
                    {(t.purpose_ru || t.category_ru) && <p className="text-xs text-gray-600" data-no-translate>{[t.purpose_ru, t.category_ru].filter(Boolean).join(' · ')}</p>}
                    {t.question && <p className="text-xs text-amber-700" data-no-translate>? {t.question}</p>}</td>
                  <td className="p-2 text-xs">{tree.label(t.account_code)}<span className="text-gray-600"> · {t.project}</span></td>
                  <td className="p-2 text-right text-green-700">{Number(t.cash_in) ? usd(t.cash_in) : ''}</td>
                  <td className="p-2 text-right">{Number(t.cash_out) ? usd(t.cash_out) : ''}</td>
                  {running && <td className="p-2 text-right font-semibold">{usd(bal)}</td>}
                  <td className="p-2 text-xs">{t.receipt || ''}</td>
                  <td className="p-2 text-xs max-w-[14rem]" data-no-translate>{t.notes}{(t.fee_wallet || t.fee_transfer) ? ` (fees ${[t.fee_wallet, t.fee_transfer].filter(Boolean).join(' + ')})` : ''}</td>
                  <td className="p-2 whitespace-nowrap">
                    <button className="p-1.5 rounded hover:bg-gray-100" title="Edit line" onClick={() => openEdit(t)}><Pencil size={15} /></button>
                    <button className="p-1.5 rounded hover:bg-red-50 text-red-700" title="Delete line" onClick={() => setDel(t)}><Trash2 size={15} /></button>
                  </td>
                </tr>
              )
            })}
          </Table>}

      <Modal open={!!form} onClose={() => setForm(null)} title={form?.id ? 'Edit line' : 'New cash book line'} size="lg">
        {form && <div className="space-y-3">
          <ErrorBox>{err}</ErrorBox>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Select label="Sheet" options={LEDGERS.map(l => ({ value: l.value, label: `${l.label} (${l.sheet})` }))} value={form.ledger}
              onChange={e => setForm(p => ({ ...p, ledger: e.target.value, side: e.target.value === 'cash_in' ? 'in' : p.side }))} />
            <Input label="Date" type="date" required max={today()} value={form.txn_date} onChange={e => setForm(p => ({ ...p, txn_date: e.target.value }))} error={errs.txn_date} />
            {form.ledger !== 'bank' && <Input label={form.ledger === 'cash_in' ? 'Received by' : 'Employee (cash holder)'} required={form.ledger === 'employee'} list="fin-holders"
              value={form.employee} onChange={e => setForm(p => ({ ...p, employee: e.target.value }))} error={errs.employee} />}
            <datalist id="fin-holders">{holderNames.filter(h => h !== 'Unassigned').map(h => <option key={h} value={h} />)}</datalist>
            <div className="sm:col-span-2"><Input label="Description – what was paid for?" required value={form.description} onChange={e => setForm(p => ({ ...p, description: e.target.value }))} error={errs.description} /></div>
            <Input label="Project" list="fin-projects" value={form.project} onChange={e => setForm(p => ({ ...p, project: e.target.value }))} />
            <datalist id="fin-projects">{PROJECTS.map(p => <option key={p} value={p} />)}</datalist>
            <div className="sm:col-span-2">
              <Select label="Budget item (CF Zimb line)" required placeholder="Pick the budget item" value={form.account_code} error={errs.account_code}
                onChange={e => setForm(p => ({ ...p, account_code: e.target.value }))}
                options={postable(tree, form.ledger).map(a => ({ value: a.code, label: `${'  '.repeat(Math.max(0, a.depth - 1))}${a.label}${a.parent_code ? ` — ${tree.label(a.parent_code)}` : ''}` }))} />
            </div>
            {sideFixed ? <p className="text-sm text-gray-600 sm:pt-7">{sideFixed === 'in' ? 'Cash in' : 'Cash out / expense'}</p>
              : <Select label="Direction" options={[{ value: 'out', label: 'Cash out / expense' }, { value: 'in', label: 'Cash in' }]} value={form.side} onChange={e => setForm(p => ({ ...p, side: e.target.value }))} />}
            <NumberInput label="Amount (USD)" prefix="$" required value={form.amount} onChange={e => setForm(p => ({ ...p, amount: e.target.value }))} error={errs.amount} />
            {form.ledger === 'employee' && <Select label="Receipt?" placeholder="—" options={['Yes', 'No']} value={form.receipt} onChange={e => setForm(p => ({ ...p, receipt: e.target.value }))} />}
            {form.ledger === 'cash_in' && <>
              <Input label="Sender" value={form.sender} onChange={e => setForm(p => ({ ...p, sender: e.target.value }))} />
              <NumberInput label="Wallet fee" prefix="$" value={form.fee_wallet} onChange={e => setForm(p => ({ ...p, fee_wallet: e.target.value }))} hint="For the record only: book the fee itself as Banking services." />
              <NumberInput label="Transfer fee" prefix="$" value={form.fee_transfer} onChange={e => setForm(p => ({ ...p, fee_transfer: e.target.value }))} />
            </>}
            <div className="sm:col-span-3"><Input label="Notes" value={form.notes} onChange={e => setForm(p => ({ ...p, notes: e.target.value }))} /></div>
            <Input label="Payment purpose (RU)" value={form.purpose_ru} onChange={e => setForm(p => ({ ...p, purpose_ru: e.target.value }))} />
            <Input label="Detail category (RU)" value={form.category_ru} onChange={e => setForm(p => ({ ...p, category_ru: e.target.value }))} hint="Used in the monthly analysis, e.g. Топливо" />
            <Input label="Question" value={form.question} onChange={e => setForm(p => ({ ...p, question: e.target.value }))} />
          </div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.is_correction} onChange={e => setForm(p => ({ ...p, is_correction: e.target.checked }))} />
            Correcting entry (allowed in a closed month; may reverse a line)</label>
          <div className="flex gap-2"><button className="btn-primary flex-1" onClick={save}>{form.id ? 'Save changes' : 'Save line'}</button>
            <button className="btn-outline" onClick={() => setForm(null)}>Cancel</button></div>
        </div>}
      </Modal>

      <PasteDialog paste={paste} setPaste={setPaste} accounts={accounts.rows} tree={tree} holderNames={holderNames}
        onDone={(n, ym) => { setOk(`${n} lines added.`); setPaste(null); if (ym && ym !== month) setMonth(ym); else reloadAll() }} />

      <ConfirmDialog open={!!del} onClose={() => setDel(null)} danger confirmLabel="Delete"
        title="Delete this line?" message={del ? `${del.txn_date} · ${del.description} · ${usd(Number(del.cash_in) || Number(del.cash_out))}` : ''}
        onConfirm={() => { const t = del; setDel(null); remove(t) }} />
    </div>
  )
}

function PasteDialog({ paste, setPaste, accounts, tree, holderNames, onDone }) {
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('')
  if (!paste) return null
  const p = paste, res = p.result
  async function check() {
    setErr('')
    const r = parsePaste(p.text, accounts, p)
    let existing = 0
    try {
      const refs = r.lines.map(l => l.import_ref)
      for (let i = 0; i < refs.length; i += 150) {
        const { data, error } = await supabase.from('fin_transactions').select('import_ref').in('import_ref', refs.slice(i, i + 150))
        if (error) throw new Error(friendlyError(error))
        existing += (data || []).length
      }
    } catch (e) { setErr(e.message) }
    setPaste(x => ({ ...x, result: r, existing }))
  }
  async function saveAll() {
    setBusy(true); setErr('')
    try {
      const n = await insertLines(res.lines)
      const last = res.lines.map(l => l.txn_date).sort().pop()
      onDone(n, last && last.slice(0, 7))
    } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }
  const sum = res ? res.lines.reduce((s, l) => ({ cin: r2(s.cin + l.cash_in), cout: r2(s.cout + l.cash_out) }), { cin: 0, cout: 0 }) : null
  const months = res ? [...new Set(res.lines.map(l => l.txn_date.slice(0, 7)))].sort() : []
  return (
    <Modal open onClose={() => setPaste(null)} title="Paste lines from the spreadsheet" size="xl">
      <div className="space-y-3">
        <ErrorBox>{err}</ErrorBox>
        <p className="text-sm text-gray-700">In Excel select the lines (with the header row if you can) on the Expenses EMPL, Expenses Bank or Cash in sheet, copy, and paste here.
          Without a header row, start the selection at the Date column (Month column on Expenses Bank). Budget items must match the CF Zimb lines. Lines already in the cash book are skipped.</p>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <Select label="Sheet" options={LEDGERS.map(l => ({ value: l.value, label: l.sheet }))} value={p.ledger} onChange={e => setPaste(x => ({ ...x, ledger: e.target.value, result: null }))} />
          {p.ledger !== 'bank' && <Input label={p.ledger === 'cash_in' ? 'Received by' : 'Employee (when not in the lines)'} list="fin-holders-paste" value={p.employee} onChange={e => setPaste(x => ({ ...x, employee: e.target.value, result: null }))} />}
          <datalist id="fin-holders-paste">{holderNames.filter(h => h !== 'Unassigned').map(h => <option key={h} value={h} />)}</datalist>
          <Input label="Project (when not in the lines)" value={p.project} onChange={e => setPaste(x => ({ ...x, project: e.target.value, result: null }))} />
          {p.ledger === 'employee' && <label className="flex items-center gap-2 text-sm sm:pt-7"><input type="checkbox" checked={p.skipShareholder} onChange={e => setPaste(x => ({ ...x, skipShareholder: e.target.checked, result: null }))} />
            Skip shareholder money (it comes from the Cash in sheet)</label>}
        </div>
        <textarea className="form-input w-full font-mono text-xs" rows={8} value={p.text} placeholder="Paste here (Ctrl+V)" onChange={e => setPaste(x => ({ ...x, text: e.target.value, result: null }))} />
        {!res ? <button className="btn-primary" disabled={!p.text.trim()} onClick={check}>Check lines</button> : <>
          <div className="card text-sm space-y-1">
            <p className="font-semibold">{`${res.lines.length} lines ready · cash in ${usd(sum.cin)} · cash out ${usd(sum.cout)} · months ${months.join(', ') || '—'}`}</p>
            {p.existing > 0 && <p className="text-amber-800">{`${p.existing} of them are already in the cash book and will be skipped.`}</p>}
            {res.skipped.length > 0 && <p className="text-gray-600">{`${res.skipped.length} skipped: shareholder money is entered from the Cash in sheet.`}</p>}
            {res.problems.length > 0 && <div className="text-red-700"><p className="font-semibold">{`${res.problems.length} lines cannot be read and will not be saved:`}</p>
              <ul className="list-disc pl-5 max-h-40 overflow-y-auto">{res.problems.map(x => <li key={x.row}>{`Line ${x.row}: ${x.text}`}</li>)}</ul></div>}
          </div>
          {res.lines.length > 0 && <div className="max-h-64 overflow-y-auto border rounded-lg">
            <table className="w-full text-xs"><thead className="bg-slate sticky top-0"><tr><th className="p-1.5 text-left">Date</th><th className="p-1.5 text-left">Holder</th><th className="p-1.5 text-left">Description</th><th className="p-1.5 text-left">Budget item</th><th className="p-1.5 text-right">Cash in</th><th className="p-1.5 text-right">Cash out</th></tr></thead>
              <tbody>{res.lines.slice(0, 300).map(l => <tr key={l.import_ref} className="border-t"><td className="p-1.5"><DateText iso={l.txn_date} /></td><td className="p-1.5" data-no-translate>{l.employee || ''}</td><td className="p-1.5" data-no-translate>{l.description}</td><td className="p-1.5">{tree.label(l.account_code)}</td><td className="p-1.5 text-right">{l.cash_in ? usd(l.cash_in) : ''}</td><td className="p-1.5 text-right">{l.cash_out ? usd(l.cash_out) : ''}</td></tr>)}</tbody></table>
          </div>}
          <div className="flex gap-2">
            <button className="btn-primary flex-1" disabled={busy || !res.lines.length || res.lines.length === p.existing} onClick={saveAll}>{busy ? 'Saving…' : `Save ${res.lines.length - p.existing} new lines`}</button>
            <button className="btn-outline" onClick={() => setPaste(x => ({ ...x, result: null }))}>Back</button>
          </div>
        </>}
      </div>
    </Modal>
  )
}
