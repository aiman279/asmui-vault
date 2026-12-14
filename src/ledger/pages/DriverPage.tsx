import { ErrorBanner, LedgerGate, money, MonthNav } from '../components'
import { driverSummary } from '../stats'
import { dayLabel } from '../time'
import { useLedger } from '../useLedger'

export function DriverPage() {
  return (
    <LedgerGate>
      <DriverInner />
    </LedgerGate>
  )
}

function DriverInner() {
  const { transactions } = useLedger()
  const { days, totals, activeDays, perDay } = driverSummary(transactions)
  const income = totals.bolt + totals.grab

  return (
    <div className="stack">
      <section className="page-header">
        <div>
          <h1>Bolt & Grab</h1>
          <p className="muted">Pendapatan e-hailing tolak minyak & tol.</p>
        </div>
      </section>

      <ErrorBanner />
      <MonthNav />

      <section className="panel grab-hero">
        <p className="grab-hero__label">Bersih bulan ni</p>
        <p className="grab-hero__value">{money(totals.net)}</p>
        <p className="hero-balance__sub">
          {activeDays} hari drive · purata {money(perDay)} sehari
        </p>
      </section>

      <section className="panel">
        <div className="summary-rows">
          <div className="summary-row">
            <span>Bolt</span>
            <strong className="text-positive">{money(totals.bolt)}</strong>
          </div>
          <div className="summary-row">
            <span>Grab</span>
            <strong className="text-positive">{money(totals.grab)}</strong>
          </div>
          <div className="summary-row">
            <span>Jumlah income</span>
            <strong>{money(income)}</strong>
          </div>
          <div className="summary-row">
            <span>Minyak</span>
            <strong className="text-danger">−{money(totals.fuel)}</strong>
          </div>
          <div className="summary-row">
            <span>Tol</span>
            <strong className="text-danger">−{money(totals.toll)}</strong>
          </div>
          <div className="summary-row summary-row--total">
            <span>Bersih</span>
            <strong>{money(totals.net)}</strong>
          </div>
        </div>
        <p className="form-hint">Minyak & tol dikira dari subkategori Transport → Minyak / Tol.</p>
      </section>

      {days.length ? (
        <section className="panel">
          <h2>Ikut hari</h2>
          <div className="entry-list">
            {days.map((d) => (
              <div key={d.date} className="entry">
                <div>
                  <p className="entry__title">{dayLabel(d.date)}</p>
                  <p className="entry__meta">
                    Bolt {money(d.bolt)} · Grab {money(d.grab)} · Minyak {money(d.fuel)} · Tol {money(d.toll)}
                  </p>
                </div>
                <div className="entry__right">
                  <p className={`entry__amount entry__amount--${d.net >= 0 ? 'in' : 'out'}`}>{money(d.net)}</p>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : (
        <p className="muted">Belum ada rekod Bolt/Grab untuk bulan ni.</p>
      )}
    </div>
  )
}
