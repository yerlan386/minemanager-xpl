import { useCallback, useEffect, useState } from 'react'
import { opsSelect } from '../lib/ops'

/** Loads a table or view straight from the server; rows is null while loading. */
export function useRows(table, opts) {
  const [rows, setRows] = useState(null)
  const [err, setErr] = useState('')
  const key = JSON.stringify(opts || {})
  const load = useCallback(async () => {
    setErr('')
    try { setRows(await opsSelect(table, opts)) } catch (e) { setErr(e.message); setRows([]) }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [table, key])
  useEffect(() => { load() }, [load])
  return { rows, err, reload: load }
}
