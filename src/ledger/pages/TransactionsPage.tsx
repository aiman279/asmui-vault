import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { SpendDonut } from '../Donut'
import { FeedList } from '../FeedList'
import { activeCount, applyFilter, EMPTY_FILTER, FilterSheet, type TxFilter } from '../FilterSheet'
import { Icon } from '../icons'
import { byCategory, monthTotals } from '../stats'
import { monthKeyNow, monthLabel, shiftMonth } from '../time'
import { ErrorBanner, LedgerGate, money } from '../ui'
import { useLedger } from '../useLedger'
import { useEntry } from '../EntrySheet'
import { rest } from '../../lib/sb'
import type { Transaction } from '../types'
import { t } from '../i18n'

const MONTHS_FULL = [t('Januari'), t('Februari'), t('Mac'), t('April'), t('Mei'), t('Jun'), t('Julai'), t('Ogos'), t('September'), t('Oktober'), t('November'), t('Disember')]

export function TransactionsPage() {
  return (
    <LedgerGate>
      <TransactionsInner />
    </LedgerGate>
  )
}

function TransactionsInner() {
  const { feed, accounts, categoryName, reportTransactions, month, setMonth } = useLedger()
  const [params, setParams] = useSearchParams()
  const [filter, setFilter] = useState<TxFilter>(EMPTY_FILTER)
  const [sheet, setSheet] = useState(false)
  const [q, setQ] = useState('')
  const [searching, setSearching] = useState(false)

  // From a push ("AEON QR · kedai apa?", ?edit=<id>): open that entry with the note ready to type.
  const openEntry = useEntry()
  useEffect(() => {
    const id = params.get('edit')
    if (!id) return
    const next = new URLSearchParams(params)
    next.delete('edit')
    setParams(next, { replace: true })
    const loaded = feed.find((i) => i.kind === 'tx' && i.tx.id === id)
    if (loaded && loaded.kind === 'tx') {
      openEntry({ mode: 'edit-tx', tx: loaded.tx, focusNote: true })
      return
    }
    void rest<Transaction[]>(`transactions?id=eq.${encodeURIComponent(id)}&select=*`)
      .then((rows) => rows[0] && openEntry({ mode: 'edit-tx', tx: { ...rows[0], amount: Number(rows[0].amount) }, focusNote: true }))
      .catch(() => {})
  }, [params, setParams, feed, openEntry])

  // Coming from an account card (?account=…): start with that account filtered.
  useEffect(() => {
    const acc = params.get('account')
    if (acc) {
      setFilter({ ...EMPTY_FILTER, accounts: [acc] })
      const next = new URLSearchParams(params)
      next.delete('account')
      setParams(next, { replace: true })
    }
  }, [params, setParams])

  const searched = useMemo(() => {
    const needle = q.trim().toLowerCase()
    if (!needle) return feed
    return feed.filter((item) =>
      item.kind === 'tx'
        ? `${item.tx.note} ${categoryName(item.tx.category_id)} ${categoryName(item.tx.subcategory_id)} ${item.tx.amount}`.toLowerCase().includes(needle)
        : `${item.transfer.note} ${item.transfer.amount} transfer`.toLowerCase().includes(needle),
    )
  }, [feed, q, categoryName])

  const items = useMemo(() => applyFilter(searched, filter, categoryName), [searched, filter, categoryName])
  const nActive = activeCount(filter)

  const reportIds = useMemo(() => new Set(reportTransactions.map((x) => x.id)), [reportTransactions])
  const scoped = items.flatMap((i) => (i.kind === 'tx' && reportIds.has(i.tx.id) ? [i.tx] : []))
  const filterLabel = (() => {
    if (!nActive) return t('Semua transaksi')
    if (filter.accounts.length === 1 && nActive === 1) return accounts.find((a) => a.id === filter.accounts[0])?.name ?? t('Tiada akaun')
    if (filter.kinds.length === 1 && nActive === 1)
      return filter.kinds[0] === 'income' ? t('Masuk sahaja') : filter.kinds[0] === 'expense' ? t('Keluar sahaja') : t('Transfer sahaja')
    return t('{n} tapisan aktif', { n: nActive })
  })()
  const totals = monthTotals(scoped)
  const slices = byCategory(scoped, 'expense').map((c) => ({ ...c, label: categoryName(c.id) }))
  const [y, m] = month.split('-').map(Number)

  return (
    <div className="stack">
      <div className="top">
        <h1>{t('Transaksi')}</h1>
        <button type="button" className="round-btn" aria-label={t('Cari')} onClick={() => setSearching(!searching)}>
          <Icon name="search" size={20} />
        </button>
      </div>

      {searching ? (
        <input className="input" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Cari nota, kategori, amaun')} />
      ) : null}

      <ErrorBanner />

      <div className="pill-row">
        <button type="button" className="pill-nav" onClick={() => setMonth(shiftMonth(month, -1))} aria-label={t('Bulan sebelum')}>
          ‹
        </button>
        <div className="pill" style={{ flex: 1 }}>
          <Icon name="file" size={18} />
          <strong>
            {MONTHS_FULL[m - 1]} {y}
          </strong>
          {month !== monthKeyNow() ? (
            <button type="button" className="link" style={{ marginLeft: 'auto' }} onClick={() => setMonth(monthKeyNow())}>
              {t('Ke {month}', { month: monthLabel(monthKeyNow()) })}
            </button>
          ) : null}
        </div>
        <button type="button" className="pill-nav" onClick={() => setMonth(shiftMonth(month, 1))} aria-label={t('Bulan seterusnya')}>
          ›
        </button>
      </div>

      <div className="fs-bar">
        <button type="button" className="pill" style={{ flex: 1 }} onClick={() => setSheet(true)}>
          <Icon name="sliders" size={18} />
          <strong>{filterLabel}</strong>
          <span style={{ marginLeft: 'auto' }}>⌄</span>
        </button>
        {nActive ? (
          <button type="button" className="pill-nav" onClick={() => setFilter(EMPTY_FILTER)} aria-label={t('Reset')}>
            ✕
          </button>
        ) : null}
        <button type="button" className={`pill-nav${nActive ? ' on' : ''}`} onClick={() => setSheet(true)} aria-label={t('Tapis & susun')}>
          <Icon name="filter" size={18} />
        </button>
      </div>

      <div className="card" style={{ padding: 20 }}>
        <p className="muted" style={{ fontWeight: 600, marginBottom: 14 }}>
          {t('Ke mana duit pergi')}
        </p>
        <SpendDonut slices={slices} total={totals.expense} />
        <div className="io">
          <div>
            <span>{t('Masuk')}</span>
            <strong className="in">{money(totals.income)}</strong>
          </div>
          <div>
            <span>{t('Keluar')}</span>
            <strong className="neg">{money(totals.expense)}</strong>
          </div>
          <div>
            <span>{t('Bersih')}</span>
            <strong>
              {totals.net >= 0 ? '+' : ''}
              {money(totals.net)}
            </strong>
          </div>
        </div>
      </div>

      <FeedList items={items} emptyText={t('Tiada rekod untuk tapisan ni.')} />

      {sheet ? (
        <FilterSheet value={filter} onApply={setFilter} onClose={() => setSheet(false)} countFor={(f) => applyFilter(searched, f, categoryName).length} />
      ) : null}
    </div>
  )
}
