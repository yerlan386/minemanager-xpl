// Spreadsheet export (CSV opens in Excel / Google Sheets). Every export is written to the audit history.
import { logEvent } from './audit'

const cell = v => {
  if (v === null || v === undefined) return ''
  const s = typeof v === 'object' ? JSON.stringify(v) : String(v)
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** columns: [{ key, label, value?: row => any }] */
export function exportCsv(filename, columns, rows) {
  const head = columns.map(c => cell(c.label)).join(',')
  const body = rows.map(r => columns.map(c => cell(c.value ? c.value(r) : r[c.key])).join(',')).join('\n')
  const blob = new Blob(['﻿' + head + '\n' + body], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  logEvent('export', { file: a.download, rows: rows.length })
}
