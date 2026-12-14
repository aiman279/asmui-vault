import { useState } from 'react'
import { Link } from 'react-router-dom'
import { FeedList } from '../FeedList'
import { accountIcon } from '../meta'
import { driverSummary, monthTotals } from '../stats'
import { monthKeyNow, monthLabel } from '../time'
import { BigMoney, ErrorBanner, LedgerGate, money } from '../ui'
import { useLedger } from '../useLedger'

const HIDE_KEY = 'sidecash-hide-balance'

export function HomePage() {
  return (
    <LedgerGate>
      <HomeInner />
    </LedgerGate>
  )
}

function HomeInner() {
  const { balances, transactions, feed, reviewCount, month, setMonth, loading, refresh } = useLedger()
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(HIDE_KEY) === '1'
    } catch {
      return false
    }
  })
  const toggle = () => {
    setHidden((h) => {
      try {
        localStorage.setItem(HIDE_KEY, h ? '0' : '1')
      } catch {
        /* ignore */
      }
      return !h
    })
  }

  const visible = balances.filter((b) => !b.archived)
  const total = visible.reduce((s, b) => s + b.balance, 0)
  const totals = monthTotals(transactions)
  const driver = driverSummary(transactions)
  const isNow = month === monthKeyNow()

  return (
    <div className="stack">
      <div className="top">
        <span className="muted small">{loading ? 'Mengemas kini…' : 'Sidecash'}</span>
        <button type="button" className="link" onClick={() => void refresh()}>
          Muat semula
        </button>
      </div>

      <ErrorBanner />

      <section className="hero">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span className="hero__label">Jumlah baki</span>
          <button type="button" className="eye" onClick={toggle} aria-label={hidden ? 'Tunjuk baki' : 'Sorok baki'}>
            {hidden ? '🙈' : '👁'}
          </button>
        </div>
        <BigMoney value={total} hidden={hidden} />
        <div className="hero__sub">
          <span className="in">+{hidden ? '••' : money(totals.income)}</span>
          <span className="muted">−{hidden ? '••' : money(totals.expense)}</span>
          <span className="faint">{monthLabel(month)}</span>
        </div>
      </section>

      {reviewCount > 0 ? (
        <Link to="/semak" className="banner banner--warn">
          🟡 {reviewCount} notification perlu disemak →
        </Link>
      ) : null}

      <div className="acc-scroll">
        {visible.map((b) => (
          <Link key={b.id} to={`/tx?account=${b.id}`} className="acc">
            <div className="acc__name">
              {accountIcon(b.type)} {b.name}
            </div>
            <div className={`acc__bal${b.balance < 0 ? ' neg' : ''}`}>{hidden ? 'RM ••••' : money(b.balance)}</div>
          </Link>
        ))}
      </div>

      <Link to="/driver" className="card" style={{ display: 'block' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <span className="muted small">🚗 Bolt & Grab bersih</span>
          <span className="faint small">{driver.activeDays} hari ›</span>
        </div>
        <div style={{ marginTop: 6, fontSize: '1.5rem', fontWeight: 700 }}>{money(driver.totals.net)}</div>
        <div className="muted small" style={{ marginTop: 2 }}>
          Income {money(driver.totals.bolt + driver.totals.grab)} · minyak & tol −{money(driver.totals.fuel + driver.totals.toll)}
        </div>
      </Link>

      <div className="top" style={{ minHeight: 0, marginTop: 4 }}>
        <span className="section-title" style={{ margin: 0 }}>
          Terkini
        </span>
        {isNow ? (
          <Link to="/tx" className="link">
            Lihat semua
          </Link>
        ) : (
          <button type="button" className="link" onClick={() => setMonth(monthKeyNow())}>
            Bulan ni
          </button>
        )}
      </div>
      <FeedList items={feed.slice(0, 12)} emptyText="Belum ada transaksi bulan ni. Tekan + untuk tambah." />
    </div>
  )
}
