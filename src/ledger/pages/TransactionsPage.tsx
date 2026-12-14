import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { SpendDonut } from '../Donut'
import { FeedList } from '../FeedList'
import { Icon } from '../icons'
import { byCategory, monthTotals } from '../stats'
import { monthKeyNow, monthLabel, shiftMonth } from '../time'
import { ErrorBanner, LedgerGate, money } from '../ui'
import { useLedger } from '../useLedger'
import { t } from '../i18n'

type TypeFilter = 'all' | 'expense' | 'income' | 'transfer'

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
  const account = params.get('account') ?? ''
  const [type, setType] = useState<TypeFilter>('all')
  const [q, setQ] = useState('')
  const [searching, setSearching] = useState(false)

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

  const scoped = reportTransactions.filter((t) => !account || t.account_id === account)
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

      <div className="grid2">
        <label className="pill pill--select">
          <Icon name="sliders" size={18} />
          <select value={type} onChange={(e) => setType(e.target.value as TypeFilter)}>
            <option value="all">{t('Semua transaksi')}</option>
            <option value="expense">{t('Keluar sahaja')}</option>
            <option value="income">{t('Masuk sahaja')}</option>
            <option value="transfer">{t('Transfer sahaja')}</option>
          </select>
        </label>
        <label className="pill pill--select">
          <Icon name="landmark" size={18} />
          <select value={account} onChange={(e) => setAccount(e.target.value)}>
            <option value="">{t('Semua akaun')}</option>
            {accounts
              .filter((a) => !a.archived)
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
          </select>
        </label>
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
    </div>
  )
}
