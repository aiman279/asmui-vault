import { driverSummary } from '../stats'
import { dayLabel } from '../time'
import { ErrorBanner, LedgerGate, money, MonthNav, Top } from '../ui'
import { useLedger } from '../useLedger'
import { t } from '../i18n'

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
        <span className="hero__label">{t('Bersih Bolt & Grab')}</span>
        <div className="hero__value">
          <small>RM</small>
          {totals.net.toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
        </div>
        <div className="hero__sub">
          <span className="muted">{t('{n} hari drive', { n: activeDays })}</span>
          <span className="muted">{t('purata {amount}/hari', { amount: money(perDay) })}</span>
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
          <div className="stat__label">{t('Minyak')}</div>
          <div className="stat__value">−{money(totals.fuel)}</div>
        </div>
        <div className="stat">
          <div className="stat__label">{t('Tol')}</div>
          <div className="stat__value">−{money(totals.toll)}</div>
        </div>
      </div>

      <div className="card">
        <div className="kv">
          <span className="muted">{t('Jumlah income')}</span>
          <span>{money(income)}</span>
        </div>
        <div className="kv">
          <span className="muted">{t('Kos (minyak + tol)')}</span>
          <span>−{money(totals.fuel + totals.toll)}</span>
        </div>
        <div className="kv kv--total">
          <span>{t('Bersih')}</span>
          <span>{money(totals.net)}</span>
        </div>
      </div>

      <span className="section-title">{t('Ikut hari')}</span>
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
                    {t('Bolt {bolt} · Grab {grab} · kos {cost}', { bolt: money(d.bolt), grab: money(d.grab), cost: money(d.fuel + d.toll) })}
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
        <div className="card empty">{t('Belum ada rekod Bolt/Grab bulan ni.')}</div>
      )}
      <p className="faint small" style={{ padding: '0 4px' }}>
        {t('Minyak & tol dikira dari subkategori Transport → Minyak / Tol.')}
      </p>
    </div>
  )
}
