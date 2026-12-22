import { driverSummary } from '../stats'
import { dayLabel, nowParts } from '../time'
import { useGoals } from '../goals'
import { round2 } from '../stats'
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
  const g = useGoals()
  const carLoan = round2(
    g.loans.filter((l) => /kereta|car/i.test(l.name) && l.monthly_payment > 0).reduce((s, l) => s + l.monthly_payment, 0),
  )

  // This week (Mon–Sun, Malaysia time) and last week, from the days loaded for this month.
  const today = nowParts().date
  const dow = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7 // Monday = 0
  const shift = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10)
  const weekStart = shift(today, -dow)
  const week = (from: string, to: string) => {
    const list = days.filter((d) => d.date >= from && d.date <= to)
    const inc = round2(list.reduce((s, d) => s + d.bolt + d.grab, 0))
    const cost = round2(list.reduce((s, d) => s + d.fuel + d.toll, 0))
    return { inc, cost, net: round2(inc - cost), driven: list.filter((d) => d.bolt + d.grab > 0).length }
  }
  const thisWeek = week(weekStart, shift(weekStart, 6))
  const lastWeek = week(shift(weekStart, -7), shift(weekStart, -1))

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
        {carLoan > 0 ? (
          <div className="kv">
            <span className="muted">{t('Lepas tolak loan kereta ({a}/bulan)', { a: money(carLoan) })}</span>
            <span className={totals.net - carLoan < 0 ? 'neg' : ''}>{money(round2(totals.net - carLoan))}</span>
          </div>
        ) : null}
      </div>

      <span className="section-title">{t('Minggu ni')}</span>
      <div className="card driver-week">
        <div className="driver-week__main">
          <div>
            <span className="muted small">{t('Bersih minggu ni')}</span>
            <strong className={thisWeek.net < 0 ? 'neg' : 'in'}>{money(thisWeek.net)}</strong>
          </div>
          <div style={{ textAlign: 'right' }}>
            <span className="muted small">{t('Minggu lepas')}</span>
            <strong>{money(lastWeek.net)}</strong>
          </div>
        </div>
        <div className="kv">
          <span className="muted">{t('Income')}</span>
          <span>{money(thisWeek.inc)}</span>
        </div>
        <div className="kv">
          <span className="muted">{t('Kos (minyak + tol)')}</span>
          <span>−{money(thisWeek.cost)}</span>
        </div>
        <div className="kv">
          <span className="muted">{t('Hari drive')}</span>
          <span>
            {thisWeek.driven}
            {thisWeek.driven ? ` · ${t('purata {amount}/hari', { amount: money(round2(thisWeek.net / thisWeek.driven)) })}` : ''}
          </span>
        </div>
        {weekStart.slice(0, 7) !== today.slice(0, 7) ? <p className="small faint">{t('Hari dari bulan lepas dalam minggu ni tak dikira.')}</p> : null}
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
