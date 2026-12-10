// Cash book helpers: chart of accounts tree, loading transactions, pasting
// lines copied from the finance workbook (Expenses EMPL / Expenses Bank / Cash in).
import { supabase } from '../../lib/supabase'
import { friendlyError } from '../../lib/validate'

export const LEDGERS = [
  { value: 'employee', label: 'Employee cash', channel: 'cash', sheet: 'Expenses EMPL' },
  { value: 'bank', label: 'Bank', channel: 'bank', sheet: 'Expenses Bank' },
  { value: 'cash_in', label: 'Cash in', channel: 'cash', sheet: 'Cash in' },
]
export const ledgerOf = v => LEDGERS.find(l => l.value === v) || LEDGERS[0]
export const PROJECTS = ['Njeni', 'General Expenses', 'Special Grant', 'Angwa']

export const r2 = v => Math.round((Number(v) || 0) * 100) / 100
export const monthStart = ym => `${ym}-01`
export const nextMonth = ym => { const [y, m] = ym.split('-').map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}` }
export function monthsBetween(from, to) { const out = []; let m = from; while (m <= to && out.length < 60) { out.push(m); m = nextMonth(m) } return out }
export const monthLabel = ym => new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1, 1).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })

/** Accounts in CF Zimb order with depth, children and a name in the chosen language. */
export function buildTree(accounts, lang = 'en') {
  const list = [...(accounts || [])].sort((a, b) => a.sort - b.sort)
  const byCode = Object.fromEntries(list.map(a => [a.code, { ...a, children: [] }]))
  for (const a of Object.values(byCode)) if (a.parent_code && byCode[a.parent_code]) byCode[a.parent_code].children.push(a.code)
  const depth = c => { let d = 0, p = byCode[c]?.parent_code; while (p) { d++; p = byCode[p]?.parent_code } return d }
  const ordered = list.map(a => ({ ...byCode[a.code], depth: depth(a.code), label: lang === 'ru' && a.name_ru ? a.name_ru : a.name_en }))
  return { ordered, byCode, label: c => { const a = byCode[c]; return !a ? c : (lang === 'ru' && a.name_ru ? a.name_ru : a.name_en) } }
}
/** Accounts a line can be posted to (no subtotal lines). */
export const postable = (tree, ledger) => tree.ordered.filter(a => a.active && a.kind !== 'group'
  && (ledger !== 'cash_in' || a.kind === 'receipt' || a.kind === 'opening'))

/** All transactions in [fromYm, toYm] (pages through the 1000-row limit). */
export async function loadTransactions(fromYm, toYm) {
  const out = []
  for (let page = 0; page < 50; page++) {
    let q = supabase.from('fin_transactions').select('*')
      .order('txn_date', { ascending: true }).order('created_at', { ascending: true })
      .range(page * 1000, page * 1000 + 999)
    if (fromYm) q = q.gte('txn_date', monthStart(fromYm))
    if (toYm) q = q.lt('txn_date', monthStart(nextMonth(toYm)))
    const { data, error } = await q
    if (error) throw new Error(friendlyError(error))
    out.push(...data)
    if (data.length < 1000) break
  }
  return out
}

/** A stable key for a line, so pasting the same lines twice does not double them. */
export function lineRef(t, n = 0) {
  const k = [t.ledger, t.txn_date, (t.employee || '').trim().toLowerCase(), t.account_code, r2(t.cash_in).toFixed(2), r2(t.cash_out).toFixed(2),
    (t.description || '').trim().toLowerCase().replace(/\s+/g, ' ')].join('|')
  return `${k}#${n}`
}

// ---------------------------------------------------------------------------
// Paste from the workbook
// ---------------------------------------------------------------------------
const norm = s => String(s ?? '').toLowerCase().replace(/[▼?]/g, '').replace(/\s+/g, ' ').trim()
// header text in the sheets -> field
const HEADERS = [
  [/^date$/, 'date'], [/^month$/, 'month'], [/^year$/, 'year'], [/^#$/, 'no'],
  [/^description/, 'description'], [/^project/, 'project'], [/^budget item/, 'item'],
  [/^cash in$/, 'cash_in'], [/^cash out/, 'cash_out'], [/^account balance/, 'balance'], [/^receipt/, 'receipt'],
  [/^notes 2$/, 'purpose_ru'], [/^notes$/, 'notes'], [/^line check$/, 'employee'], [/^employee/, 'employee'],
  [/^payment purpose/, 'purpose_ru'], [/^questions$/, 'category_ru'], [/^комісія гаманець|^wallet fee/, 'fee_wallet'],
  [/^комісія фінсей|^transfer fee/, 'fee_transfer'], [/^sender|^отправитель/, 'sender'],
]
// column order when the header row was not copied (starting at the Date column of each sheet)
const DEFAULT_COLS = {
  employee: ['date', 'year', 'month', 'description', 'project', 'item', 'cash_in', 'cash_out', 'balance', 'receipt', 'notes', 'employee', 'purpose_ru', 'category_ru', 'question'],
  bank: ['month', 'date', 'description', 'project', 'item', 'cash_in', 'cash_out', 'balance', 'notes', 'purpose_ru'],
  cash_in: ['date', 'description', 'project', 'item', 'cash_in', 'fee_wallet', 'fee_transfer', 'notes'],
}

export function parseAmount(v) {
  if (v === null || v === undefined) return 0
  const s = String(v).replace(/US\$|\$|\s/g, '').replace(/,/g, '')
  if (s === '' || s === '-' || s === '-0.00') return 0
  const n = Number(s.replace(/^\((.*)\)$/, '-$1'))
  return Number.isFinite(n) ? n : NaN
}
export function parseDate(v) {
  const s = String(v ?? '').trim()
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)            // 10/21/2026 (as the sheets show it)
  if (m) return `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`
  m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/)            // 21.10.2026
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  return null
}

/**
 * Turns text copied from the workbook into lines ready to save.
 * accounts: fin_accounts rows. opts: { ledger, employee, project, skipShareholder }
 * Returns { lines, problems, skipped }.
 */
export function parsePaste(text, accounts, opts) {
  const rows = String(text || '').replace(/\r/g, '').split('\n').map(l => l.split('\t')).filter(r => r.some(c => c.trim() !== ''))
  if (!rows.length) return { lines: [], problems: [], skipped: [] }
  let cols = DEFAULT_COLS[opts.ledger]
  const head = rows[0].map(norm)
  const mapped = head.map(h => (HEADERS.find(([re]) => re.test(h)) || [])[1] || null)
  const hasHeader = mapped.includes('item') && (mapped.includes('cash_in') || mapped.includes('cash_out'))
  if (hasHeader) { cols = mapped; rows.shift() }
  const byName = {}
  for (const a of accounts) {
    if (a.kind === 'group') continue
    byName[norm(a.name_en)] = a; if (a.sheet_name) byName[norm(a.sheet_name)] = a
  }
  const ledger = ledgerOf(opts.ledger)
  const lines = [], problems = [], skipped = []
  const seen = {}
  rows.forEach((r, i) => {
    const v = {}; cols.forEach((c, j) => { if (c) v[c] = (r[j] ?? '').trim() })
    const rowNo = i + 1
    if (!v.item && !v.cash_in && !v.cash_out) return
    if (/^total/i.test(v.description || '') && !v.item) return
    const acc = byName[norm(v.item)]
    let cin = parseAmount(v.cash_in), cout = parseAmount(v.cash_out), corr = false
    // A minus amount in the sheet reverses a line: book it on the other side as a correction.
    if (cout < 0) { cin = (cin || 0) - cout; cout = 0; corr = true }
    if (cin < 0) { cout = (cout || 0) - cin; cin = 0; corr = true }
    const date = parseDate(v.date)
    const errs = []
    if (!date) errs.push(`date "${v.date || ''}" not understood`)
    if (!acc) errs.push(`budget item "${v.item || ''}" is not in the chart of accounts`)
    if (Number.isNaN(cin) || Number.isNaN(cout)) errs.push('amount not understood')
    else if ((cin > 0) === (cout > 0)) errs.push('give cash in or cash out (one of them)')
    if (errs.length) { problems.push({ row: rowNo, text: errs.join('; '), raw: r.join(' | ') }); return }
    if (opts.skipShareholder && opts.ledger === 'employee' && acc.kind === 'receipt') {
      skipped.push({ row: rowNo, text: `${v.description || acc.name_en} ${cin}`, why: 'shareholder money is entered from the Cash in sheet' }); return
    }
    const t = {
      ledger: opts.ledger, channel: ledger.channel, txn_date: date, account_code: acc.code,
      description: v.description || acc.name_en, project: v.project || opts.project || 'Njeni',
      cash_in: r2(cin), cash_out: r2(cout), is_correction: corr,
      employee: opts.ledger === 'bank' ? null : (v.employee || opts.employee || null),
      receipt: /^y/i.test(v.receipt || '') ? 'Yes' : /^n/i.test(v.receipt || '') ? 'No' : null,
      notes: v.notes || null, purpose_ru: v.purpose_ru || null, category_ru: v.category_ru || null, question: v.question || null,
      sender: v.sender || null,
      fee_wallet: v.fee_wallet ? r2(parseAmount(v.fee_wallet)) || null : null,
      fee_transfer: v.fee_transfer ? r2(parseAmount(v.fee_transfer)) || null : null,
    }
    const base = lineRef(t, 0).slice(0, -2)
    seen[base] = (seen[base] ?? -1) + 1
    t.import_ref = `${base}#${seen[base]}`
    lines.push(t)
  })
  return { lines, problems, skipped }
}

/**
 * The CF Zimb statement for months [fromYm..toYm] from monthly totals.
 * totals: fin_month_totals rows (all months, for balances). Returns per month & channel:
 * value(code) for any line (groups add up), receipts, disposal, net, opening, closing.
 */
export function cashFlow(tree, totals, months) {
  const kind = c => tree.byCode[c]?.kind
  const signed = t => {
    const k = kind(t.account_code)
    if (k === 'receipt') return Number(t.cash_in) - Number(t.cash_out)
    if (k === 'expense' || k === 'imprest') return Number(t.cash_out) - Number(t.cash_in)
    return 0
  }
  const cell = {}   // `${ym}|${ch}|${code}` -> amount (including children)
  const net = {}    // `${ym}|${ch}` -> in - out of every line (opening included)
  const add = (k, v) => { cell[k] = r2((cell[k] || 0) + v) }
  for (const t of totals) {
    const ym = String(t.period).slice(0, 7)
    net[`${ym}|${t.channel}`] = r2((net[`${ym}|${t.channel}`] || 0) + Number(t.cash_in) - Number(t.cash_out))
    const v = signed(t); if (!v) continue
    let c = t.account_code
    while (c) { add(`${ym}|${t.channel}|${c}`, v); c = tree.byCode[c]?.parent_code }
  }
  const allMonths = Object.keys(net).map(k => k.split('|')[0])
  const out = {}
  for (const ym of months) {
    for (const ch of ['cash', 'bank']) {
      const before = Object.entries(net).filter(([k]) => k.endsWith(`|${ch}`) && k < `${ym}|`).reduce((s, [, v]) => s + v, 0)
      const opening = r2(before + (totals.filter(t => String(t.period).slice(0, 7) === ym && t.channel === ch && kind(t.account_code) === 'opening')
        .reduce((s, t) => s + Number(t.cash_in) - Number(t.cash_out), 0)))
      const receipts = cell[`${ym}|${ch}|1`] || 0
      const disposal = cell[`${ym}|${ch}|2`] || 0
      const closing = r2(before + (net[`${ym}|${ch}`] || 0))
      out[`${ym}|${ch}`] = { opening, receipts, disposal, flow: r2(receipts - disposal), closing, check: r2(opening + receipts - disposal - closing) }
    }
  }
  return { value: (ym, ch, code) => (ch === 'total' ? r2((cell[`${ym}|cash|${code}`] || 0) + (cell[`${ym}|bank|${code}`] || 0)) : (cell[`${ym}|${ch}|${code}`] || 0)),
    sums: (ym, ch) => (ch === 'total' ? sumSides(out[`${ym}|cash`], out[`${ym}|bank`]) : out[`${ym}|${ch}`]), hasData: allMonths }
}
function sumSides(a, b) { const o = {}; for (const k of Object.keys(a)) o[k] = r2(a[k] + b[k]); return o }
