import { useMemo } from 'react'
import { useEntry } from './EntrySheet'
import { Badge } from './icons'
import { catMeta } from './meta'
import { dayLabel, localParts } from './time'
import type { FeedItem } from './types'
import { money } from './ui'
import { useLedger } from './useLedger'
import { t as tr } from './i18n'
import { noteLabel } from './noteLabel'

export function FeedRow({ item }: { item: FeedItem }) {
  const open = useEntry()
  const { accountName, categoryName } = useLedger()

  if (item.kind === 'transfer') {
    const x = item.transfer
    return (
      <button type="button" className="row" onClick={() => open({ mode: 'edit-transfer', transfer: x })}>
        <Badge name="transfer" tone="#4f9dff" />
        <span className="row__main">
          <span className="row__title" style={{ display: 'block' }}>
            {accountName(x.from_account_id)} → {accountName(x.to_account_id)}
          </span>
          <span className="row__meta" style={{ display: 'block' }}>
            Transfer · {localParts(x.occurred_at).time}
            {x.note ? ` · ${noteLabel(x.note)}` : ''}
            <PendingTag state={x.pending} />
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
      <Badge name={catMeta(cat).icon} tone={catMeta(cat).tone} />
      <span className="row__main">
        <span className="row__title" style={{ display: 'block' }}>
          {noteLabel(t.note) || categoryName(cat)}
        </span>
        <span className="row__meta" style={{ display: 'block' }}>
          {categoryName(cat)} · {t.account_id ? accountName(t.account_id) : tr('Tiada akaun')} · {localParts(t.occurred_at).time}
          {t.original_currency && t.original_amount != null ? ` · ${t.original_currency} ${Number(t.original_amount).toLocaleString('en-MY')}` : ''}
          {t.source === 'auto' ? ' · auto' : ''}
          {t.exclude_from_reports ? ` · ${tr('tak dikira')}` : ''}
          {t.refund_of ? ` · ${tr('refund')}` : ''}
          <PendingTag state={t.pending} />
        </span>
      </span>
      <span className={`row__right ${t.type === 'income' ? 'in' : 'out'}`}>
        {t.type === 'income' ? '+' : '−'}
        {money(t.amount)}
      </span>
    </button>
  )
}

function PendingTag({ state }: { state?: 'queued' | 'error' }) {
  if (!state) return null
  return state === 'error' ? (
    <span style={{ color: 'var(--red)' }}> · ⚠ {tr('gagal dihantar')}</span>
  ) : (
    <span style={{ color: 'var(--amber)' }}> · ⏳ {tr('belum dihantar')}</span>
  )
}

const DAYS = [tr('AHAD'), tr('ISNIN'), tr('SELASA'), tr('RABU'), tr('KHAMIS'), tr('JUMAAT'), tr('SABTU')]
const MONTHS = ['JAN', 'FEB', tr('MAC'), 'APR', tr('MEI'), 'JUN', 'JUL', tr('OGO'), 'SEP', tr('OKT'), 'NOV', tr('DIS')]

function dayHead(date: string): string {
  const d = new Date(`${date}T00:00:00Z`)
  const label = dayLabel(date)
  const full = `${DAYS[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`
  return label === tr('Hari ini') || label === tr('Semalam') ? `${label.toUpperCase()} · ${full}` : full
}

/** Feed grouped by day: a header with the day's net, then one card per day. */
export function FeedList({ items, emptyText = tr('Tiada rekod.') }: { items: FeedItem[]; emptyText?: string }) {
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
    <div className="stack" style={{ gap: 10 }}>
      {groups.map(([date, rows]) => {
        const net = rows.reduce((s, r) => {
          if (r.kind !== 'tx' || r.tx.exclude_from_reports) return s
          return s + (r.tx.type === 'income' ? r.tx.amount : -r.tx.amount)
        }, 0)
        return (
          <section key={date}>
            <div className="day-head">
              <span>{dayHead(date)}</span>
              <span className={net > 0 ? 'in' : net < 0 ? 'neg' : 'faint'}>
                {net > 0 ? '+' : net < 0 ? '−' : ''}
                {money(Math.abs(Math.round(net * 100) / 100))}
              </span>
            </div>
            <div className="card card--flush">
              <div className="list">
                {rows.map((r) => (
                  <FeedRow key={r.kind === 'tx' ? r.tx.id : r.transfer.id} item={r} />
                ))}
              </div>
            </div>
          </section>
        )
      })}
    </div>
  )
}
