import { useMemo, useState } from 'react'
import { ErrorBanner, LedgerGate, money, MonthNav } from '../components'
import { monthTotals } from '../stats'
import { dayLabel, localParts } from '../time'
import { TxForm, type FormTarget } from '../TxForm'
import type { FeedItem } from '../types'
import { useLedger } from '../useLedger'

export function TransactionsPage() {
  return (
    <LedgerGate>
      <TransactionsInner />
    </LedgerGate>
  )
}

type TypeFilter = 'all' | 'income' | 'expense' | 'transfer'

function TransactionsInner() {
  const { feed, accounts, accountName, categoryName, transactions } = useLedger()
  const [target, setTarget] = useState<FormTarget | null>(null)
  const [account, setAccount] = useState('')
  const [type, setType] = useState<TypeFilter>('all')
  const [q, setQ] = useState('')

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return feed.filter((item) => {
      if (item.kind === 'tx') {
        const t = item.tx
        if (type === 'transfer' || (type !== 'all' && t.type !== type)) return false
        if (account && t.account_id !== account) return false
        if (needle && !`${t.note} ${categoryName(t.category_id)} ${t.amount}`.toLowerCase().includes(needle)) return false
        return true
      }
      const x = item.transfer
      if (type !== 'all' && type !== 'transfer') return false
      if (account && x.from_account_id !== account && x.to_account_id !== account) return false
      if (needle && !`${x.note} ${x.amount} transfer`.toLowerCase().includes(needle)) return false
      return true
    })
  }, [feed, type, account, q, categoryName])

  const groups = useMemo(() => {
    const map = new Map<string, FeedItem[]>()
    for (const item of filtered) {
      const d = localParts(item.at).date
      map.set(d, [...(map.get(d) ?? []), item])
    }
    return [...map.entries()]
  }, [filtered])

  const totals = monthTotals(
    transactions.filter((t) => (!account || t.account_id === account) && (type === 'all' || t.type === type)),
  )

  return (
    <div className="stack">
      <section className="page-header">
        <div>
          <h1>Transaksi</h1>
          <p className="muted">Semua duit masuk, keluar & transfer.</p>
        </div>
        <button
          type="button"
          className="btn btn--primary"
          onClick={() => setTarget(target ? null : { mode: 'new', kind: 'expense' })}
        >
          {target ? 'Tutup' : '+ Tambah'}
        </button>
      </section>

      <ErrorBanner />
      {target ? <TxForm key={JSON.stringify(target).slice(0, 80)} target={target} onDone={() => setTarget(null)} /> : null}

      <MonthNav />

      <section className="panel form ledger-filters">
        <div className="segmented segmented--4">
          {(['all', 'expense', 'income', 'transfer'] as const).map((k) => (
            <button key={k} type="button" className={`segmented__btn${type === k ? ' is-active' : ''}`} onClick={() => setType(k)}>
              {k === 'all' ? 'Semua' : k === 'expense' ? 'Keluar' : k === 'income' ? 'Masuk' : 'Transfer'}
            </button>
          ))}
        </div>
        <div className="ledger-row2">
          <select value={account} onChange={(e) => setAccount(e.target.value)}>
            <option value="">Semua akaun</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari…" />
        </div>
        {type !== 'transfer' ? (
          <p className="form-hint">
            Masuk {money(totals.income)} · Keluar {money(totals.expense)}
          </p>
        ) : null}
      </section>

      {groups.length === 0 ? <p className="muted">Tiada rekod untuk bulan ni.</p> : null}

      {groups.map(([date, items]) => (
        <section key={date} className="panel">
          <p className="eyebrow">{dayLabel(date)}</p>
          <div className="entry-list">
            {items.map((item) =>
              item.kind === 'tx' ? (
                <button
                  key={item.tx.id}
                  type="button"
                  className="entry ledger-entry-btn"
                  onClick={() => setTarget({ mode: 'edit-tx', tx: item.tx })}
                >
                  <div>
                    <p className="entry__title">{item.tx.note || categoryName(item.tx.category_id)}</p>
                    <p className="entry__meta">
                      {categoryName(item.tx.subcategory_id) || categoryName(item.tx.category_id)} · {accountName(item.tx.account_id)} ·{' '}
                      {localParts(item.tx.occurred_at).time}
                      {item.tx.source === 'auto' ? ' · auto' : ''}
                      {item.tx.exclude_from_reports ? ' · tak dikira' : ''}
                    </p>
                  </div>
                  <div className="entry__right">
                    <p className={`entry__amount entry__amount--${item.tx.type === 'income' ? 'in' : 'out'}`}>
                      {item.tx.type === 'income' ? '+' : '−'}
                      {money(item.tx.amount)}
                    </p>
                  </div>
                </button>
              ) : (
                <button
                  key={item.transfer.id}
                  type="button"
                  className="entry ledger-entry-btn"
                  onClick={() => setTarget({ mode: 'edit-transfer', transfer: item.transfer })}
                >
                  <div>
                    <p className="entry__title">
                      {accountName(item.transfer.from_account_id)} → {accountName(item.transfer.to_account_id)}
                    </p>
                    <p className="entry__meta">
                      Transfer · {localParts(item.transfer.occurred_at).time}
                      {item.transfer.note ? ` · ${item.transfer.note}` : ''}
                    </p>
                  </div>
                  <div className="entry__right">
                    <p className="entry__amount">⇄ {money(item.transfer.amount)}</p>
                  </div>
                </button>
              ),
            )}
          </div>
        </section>
      ))}
    </div>
  )
}
