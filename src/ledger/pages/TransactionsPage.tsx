import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { FeedList } from '../FeedList'
import { monthTotals } from '../stats'
import { ErrorBanner, LedgerGate, money, MonthNav, Top } from '../ui'
import { useLedger } from '../useLedger'

type TypeFilter = 'all' | 'expense' | 'income' | 'transfer'

export function TransactionsPage() {
  return (
    <LedgerGate>
      <TransactionsInner />
    </LedgerGate>
  )
}

function TransactionsInner() {
  const { feed, accounts, categoryName, transactions } = useLedger()
  const [params, setParams] = useSearchParams()
  const account = params.get('account') ?? ''
  const [type, setType] = useState<TypeFilter>('all')
  const [q, setQ] = useState('')

  const setAccount = (id: string) => {
    const next = new URLSearchParams(params)
    if (id) next.set('account', id)
    else next.delete('account')
    setParams(next, { replace: true })
  }

  const items = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return feed.filter((item) => {
      if (item.kind === 'tx') {
        const t = item.tx
        if (type === 'transfer' || (type !== 'all' && t.type !== type)) return false
        if (account && t.account_id !== account) return false
        const hay = `${t.note} ${categoryName(t.category_id)} ${categoryName(t.subcategory_id)} ${t.amount}`
        return !needle || hay.toLowerCase().includes(needle)
      }
      const x = item.transfer
      if (type !== 'all' && type !== 'transfer') return false
      if (account && x.from_account_id !== account && x.to_account_id !== account) return false
      return !needle || `${x.note} ${x.amount} transfer`.toLowerCase().includes(needle)
    })
  }, [feed, type, account, q, categoryName])

  const totals = monthTotals(transactions.filter((t) => !account || t.account_id === account))

  return (
    <div className="stack">
      <Top title="Transaksi" />
      <ErrorBanner />
      <MonthNav />

      <div className="stat-grid">
        <div className="stat">
          <div className="stat__label">Masuk</div>
          <div className="stat__value in">{money(totals.income)}</div>
        </div>
        <div className="stat">
          <div className="stat__label">Keluar</div>
          <div className="stat__value">{money(totals.expense)}</div>
        </div>
      </div>

      <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔍  Cari nota, kategori, amaun" />

      <div className="seg">
        {(['all', 'expense', 'income', 'transfer'] as const).map((k) => (
          <button key={k} type="button" className={type === k ? 'on' : ''} onClick={() => setType(k)}>
            {k === 'all' ? 'Semua' : k === 'expense' ? 'Keluar' : k === 'income' ? 'Masuk' : 'Transfer'}
          </button>
        ))}
      </div>

      <div className="chips">
        <button type="button" className={`chip${!account ? ' on' : ''}`} onClick={() => setAccount('')}>
          Semua akaun
        </button>
        {accounts
          .filter((a) => !a.archived)
          .map((a) => (
            <button key={a.id} type="button" className={`chip${account === a.id ? ' on' : ''}`} onClick={() => setAccount(a.id)}>
              {a.name}
            </button>
          ))}
      </div>

      <FeedList items={items} emptyText="Tiada rekod untuk tapisan ni." />
    </div>
  )
}
