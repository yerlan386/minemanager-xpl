// Daily-operations data helpers. Volume entries go straight to the server: the
// server calculates volumes from the truck load size, so an entry is only real
// once the server has accepted it.
import { supabase } from './supabase'
import { friendlyError } from './validate'

function onlineGuard() {
  if (!navigator.onLine) throw new Error('Volume entries need a connection. Nothing was saved; try again when online.')
}
export async function opsSelect(table, { order = 'created_at', ascending = false, match, select = '*' } = {}) {
  let q = supabase.from(table).select(select).order(order, { ascending })
  if (match) q = q.match(match)
  const { data, error } = await q
  if (error) throw new Error(friendlyError(error))
  return data || []
}
export async function opsInsert(table, row) {
  onlineGuard()
  const { data, error } = await supabase.from(table).insert(row).select().single()
  if (error) throw new Error(friendlyError(error))
  return data
}
export async function opsUpdate(table, match, changes) {
  onlineGuard()
  const { error } = await supabase.from(table).update(changes).match(match)
  if (error) throw new Error(friendlyError(error))
}
export async function opsRpc(fn, args) {
  onlineGuard()
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw new Error(friendlyError(error))
  return data
}
export const m3 = v => (v === null || v === undefined || v === '' ? '—' : `${Number(v).toLocaleString(undefined, { maximumFractionDigits: 1 })} m³`)

/** Plant run hours from start and stop times (a night shift may pass midnight). */
export function plantHours(start, stop) {
  if (!start || !stop) return null
  const [h1, m1] = start.split(':').map(Number); const [h2, m2] = stop.split(':').map(Number)
  let h = (h2 * 60 + m2 - (h1 * 60 + m1)) / 60
  if (h < 0) h += 24
  return Math.round(h * 100) / 100
}
export async function opsDelete(table, match) {
  onlineGuard()
  const { error } = await supabase.from(table).delete().match(match)
  if (error) throw new Error(friendlyError(error))
}
