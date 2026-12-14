import { driverSummary } from '../stats'
import { dayLabel } from '../time'
import { ErrorBanner, LedgerGate, money, MonthNav, Top } from '../ui'
import { useLedger } from '../useLedger'

export function DriverPage() {
  return (
    <LedgerGate>
      <DriverInner />
    </LedgerGate>
  )
}

function DriverInner() {
  const { reportTransactions } = useLedger()
  const { days, totals, activeDays, perDay } = driverSummary(reportTransactions)
  const income = totals.bolt + totals.grab
  const best = Math.max(1, ...days.map((d) => d.net))

  return (
    <div className="stack">
      <Top title="Driver" />
      <ErrorBanner />
      <MonthNav />

      <section className="hero">
        <span className="hero__label">Bersih Bolt & Grab</span>
        <div className="hero__value">
          <small>RM</small>
          {totals.net.toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
        </div>
        <div className="hero__sub">
          <span className="muted">{activeDays} hari drive</span>
          <span className="muted">purata {money(perDay)}/hari</span>
        </div>
      </section>

      <div className="stat-grid">
        <div className="stat">
          <div className="stat__label">Bolt</div>
          <div className="stat__value in">{money(totals.bolt)}</div>
        </div>
        <div className="stat">
          <div className="stat__label">Grab</div>
          <div className="stat__value in">{money(totals.grab)}</div>
        </div>
        <div className="stat">
          <div className="stat__label">Minyak</div>
          <div className="stat__value">−{money(totals.fuel)}</div>
        </div>
        <div className="stat">
          <div className="stat__label">Tol</div>
          <div className="stat__value">−{money(totals.toll)}</div>
        </div>
      </div>

      <div className="card">
        <div className="kv">
          <span className="muted">Jumlah income</span>
          <span>{money(income)}</span>
        </div>
        <div className="kv">
          <span className="muted">Kos (minyak + tol)</span>
          <span>−{money(totals.fuel + totals.toll)}</span>
        </div>
        <div className="kv kv--total">
          <span>Bersih</span>
          <span>{money(totals.net)}</span>
        </div>
      </div>

      <span className="section-title">Ikut hari</span>
      {days.length ? (
        <div className="card card--flush">
          <div className="list">
            {days.map((d) => (
              <div key={d.date} className="row">
                <span className="row__main">
                  <span className="row__title" style={{ display: 'block' }}>
                    {dayLabel(d.date)}
                  </span>
                  <span className="row__meta" style={{ display: 'block' }}>
                    Bolt {money(d.bolt)} · Grab {money(d.grab)} · kos {money(d.fuel + d.toll)}
                  </span>
                  <span className="bar" style={{ display: 'block' }}>
                    <span style={{ width: `${Math.max(0, (d.net / best) * 100)}%` }} />
                  </span>
                </span>
                <span className={`row__right ${d.net >= 0 ? 'in' : 'neg'}`}>{money(d.net)}</span>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="card empty">Belum ada rekod Bolt/Grab bulan ni.</div>
      )}
      <p className="faint small" style={{ padding: '0 4px' }}>
        Minyak & tol dikira dari subkategori Transport → Minyak / Tol.
      </p>
    </div>
  )
}
