// One screen that traces a container or bar from clean-up to safe to sale.
import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { goldSelect, g } from '../../lib/gold'
import { LoadingRecords } from '../../components/ui/States'
import { NotFound } from '../system/SystemPages'
import { BackHeader, Row, StatusPill } from './common'
import { showDate } from '../../lib/dates'

export function ItemTrace() {
  const { id } = useParams()
  const [d, setD] = useState(undefined)
  useEffect(() => {
    (async () => {
      try {
        const [item] = await goldSelect('gold_items', { match: { id } })
        if (!item) { setD(null); return }
        const moves = await goldSelect('goldroom_custody', { match: { item_id: id }, order: 'moved_at', ascending: true })
        const cleanup = item.cleanup_id ? (await goldSelect('goldroom_cleanups', { match: { id: item.cleanup_id } }))[0] : null
        const pour = item.pour_id ? (await goldSelect('goldroom_pours', { match: { id: item.pour_id } }))[0] : null
        const sale = item.sale_id ? (await goldSelect('gold_sales', { match: { id: item.sale_id } }))[0] : null
        const sources = pour && item.kind === 'Bar' ? (await goldSelect('gold_items')).filter(i => pour.container_ids.includes(i.id)) : []
        setD({ item, moves, cleanup, pour, sale, sources })
      } catch { setD(null) }
    })()
  }, [id])
  if (d === undefined) return <LoadingRecords />
  if (d === null) return <NotFound />
  const { item, moves, cleanup, pour, sale, sources } = d
  return (
    <div className="space-y-4">
      <BackHeader title={`${item.kind} ${item.number}`}><StatusPill status={item.status} /></BackHeader>
      <div className="card">
        <Row label="Seal">{item.seal_no}{item.seal_hold && <span className="ml-2 text-red-700 font-semibold">on hold</span>}</Row>
        <Row label="Weight" strong>{g(item.weight_g)}</Row>
        <Row label="With">{item.holder}</Row>
        {cleanup && <Row label="From clean-up"><Link className="underline" to={`/goldroom/cleanups/${cleanup.id}`}>{showDate(cleanup.date)} · {cleanup.goldroom_person}, witness {cleanup.witness}</Link></Row>}
        {pour && <Row label={item.kind === 'Bar' ? 'Poured' : 'Poured into bar'}><Link className="underline" to={`/goldroom/pours/${pour.id}`}>{pour.date_of_pour} · bar {pour.bar_number}</Link></Row>}
        {sources.length > 0 && <Row label="Made from">{sources.map(s => <Link key={s.id} className="underline mr-2" to={`/goldroom/item/${s.id}`}>{s.number}</Link>)}</Row>}
        {sale && <Row label="Sold"><Link className="underline" to={`/goldroom/sales/${sale.id}`}>{sale.sale_date} · {sale.buyer}</Link></Row>}
      </div>
      <h3 className="font-bold text-navy">Custody chain</h3>
      <ol className="relative border-l-2 border-teal/40 ml-3 space-y-4">
        {moves.map(m => (
          <li key={m.id} className="ml-4">
            <span className="absolute -left-[7px] w-3 h-3 rounded-full bg-teal" />
            <p className="text-sm font-semibold text-navy">{m.from_status ? `${m.from_status} → ` : ''}{m.to_status}</p>
            <p className="text-xs text-gray-600">{new Date(m.moved_at).toLocaleString()} · {[m.from_person, m.to_person].filter(Boolean).join(' → ') || '—'}
              {m.place ? ` · ${m.place}` : ''} · seal {m.seal_no || '—'} · {g(m.weight_check_g)}</p>
            {m.vehicle && <p className="text-xs text-gray-600">{m.vehicle}, driver {m.driver}, escort {m.escort} to {m.destination}
              {m.arrival_confirmed_at ? ` · arrived ${new Date(m.arrival_confirmed_at).toLocaleString()}` : ' · arrival not confirmed'}</p>}
            {m.note && <p className="text-xs">{m.note}</p>}
            <p className="text-xs text-gray-600">Recorded by {m.recorded_by || '—'}</p>
          </li>
        ))}
      </ol>
    </div>
  )
}
