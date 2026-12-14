import { useMemo } from 'react'
import { useEntry } from './EntrySheet'
import { catIcon } from './meta'
import { dayLabel, localParts } from './time'
import type { FeedItem } from './types'
import { money } from './ui'
import { useLedger } from './useLedger'

export function FeedRow({ item }: { item: FeedItem }) {
  const open = useEntry()
  const { accountName, categoryName } = useLedger()

  if (item.kind === 'transfer') {
    const x = item.transfer
    return (
      <button type="button" className="row" onClick={() => open({ mode: 'edit-transfer', transfer: x })}>
        <span className="icon icon--transfer">⇄</span>
        <span className="row__main">
          <span className="row__title" style={{ display: 'block' }}>
            {accountName(x.from_account_id)} → {accountName(x.to_account_id)}
          </span>
          <span className="row__meta" style={{ display: 'block' }}>
            Transfer · {localParts(x.occurred_at).time}
            {x.note ? ` · ${x.note}` : ''}
          </span>
        </span>
        <span className="row__right faint">{money(x.amount)}</span>
      </button>
    )
  }

  const t = item.tx
  const cat = t.subcategory_id ?? t.category_id
  return (
    <button type="button" className="row" onClick={() => open({ mode: 'edit-tx', tx: t })}>
      <span className={`icon${t.type === 'income' ? ' icon--in' : ''}`}>{catIcon(cat)}</span>
      <span className="row__main">
        <span className="row__title" style={{ display: 'block' }}>
          {t.note || categoryName(cat)}
        </span>
        <span className="row__meta" style={{ display: 'block' }}>
          {categoryName(cat)} · {accountName(t.account_id)} · {localParts(t.occurred_at).time}
          {t.source === 'auto' ? ' · auto' : ''}
          {t.exclude_from_reports ? ' · tak dikira' : ''}
        </span>
      </span>
      <span className={`row__right ${t.type === 'income' ? 'in' : 'out'}`}>
        {t.type === 'income' ? '+' : '−'}
        {money(t.amount)}
      </span>
    </button>
  )
}

/** Feed grouped by day, each day with its net total. */
export function FeedList({ items, emptyText = 'Tiada rekod.' }: { items: FeedItem[]; emptyText?: string }) {
  const groups = useMemo(() => {
    const map = new Map<string, FeedItem[]>()
    for (const item of items) {
      const d = localParts(item.at).date
      map.set(d, [...(map.get(d) ?? []), item])
    }
    return [...map.entries()]
  }, [items])

  if (!items.length) return <div className="card empty">{emptyText}</div>

  return (
    <div className="card card--flush">
      {groups.map(([date, rows]) => {
        const net = rows.reduce((s, r) => {
          if (r.kind !== 'tx' || r.tx.exclude_from_reports) return s
          return s + (r.tx.type === 'income' ? r.tx.amount : -r.tx.amount)
        }, 0)
        return (
          <div key={date}>
            <div className="day-head">
              <span>{dayLabel(date)}</span>
              <span className={net > 0 ? 'in' : ''}>
                {net > 0 ? '+' : net < 0 ? '−' : ''}
                {money(Math.abs(net))}
              </span>
            </div>
            <div className="list">
              {rows.map((r) => (
                <FeedRow key={r.kind === 'tx' ? r.tx.id : r.transfer.id} item={r} />
              ))}
            </div>
          </div>
        )
      })}
    </div>
  )
}
