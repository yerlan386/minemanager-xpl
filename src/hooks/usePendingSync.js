import { useEffect, useState } from 'react'
import { onQueueChange, pendingCount } from '../lib/offlineStore'

/** Number of records saved on this device that haven't reached Supabase yet. */
export function usePendingSync() {
  const [n, setN] = useState(0)
  useEffect(() => { pendingCount().then(setN); return onQueueChange(setN) }, [])
  return n
}
