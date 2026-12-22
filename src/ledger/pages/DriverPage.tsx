import { driverSummary, round2 } from '../stats'
import { dayLabel, nowParts } from '../time'
import { useGoals } from '../goals'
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

const WEEK = ['Isn', 'Sel', 'Rab', 'Kha', 'Jum', 'Sab', 'Ahd']
const shift = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10)
const fmt = (n: number) => Math.abs(n).toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

function DriverInner() {
  const { reportTransactions } = useLedger()
  const { days, totals, activeDays, perDay } = driverSummary(reportTransactions)
  const income = round2(totals.bolt + totals.grab)
  const costs = round2(totals.fuel + totals.toll)
  const g = useGoals()
  const carLoan = round2(
    g.loans.filter((l) => /kereta|car/i.test(l.name) && l.monthly_payment > 0).reduce((s, l) => s + l.monthly_payment, 0),
  )

  // This week (Mon–Sun, Malaysia time) vs last week, from the days loaded for this month.
  const today = nowParts().date
  const dow = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7 // Monday = 0
  const weekStart = shift(today, -dow)
  const byDate = new Map(days.map((d) => [d.date, d]))
  const weekDays = WEEK.map((label, i) => {
    const date = shift(weekStart, i)
    const d = byDate.get(date)
    return { label, date, net: d ? d.net : 0, future: date > today }
  })
  const sumNet = (from: string, to: string) => round2(days.filter((d) => d.date >= from && d.date <= to).reduce((s, d) => s + d.net, 0))
  const thisWeek = sumNet(weekStart, shift(weekStart, 6))
  const lastWeek = sumNet(shift(weekStart, -7), shift(weekStart, -1))
  const weekTop = Math.max(1, ...weekDays.map((d) => Math.abs(d.net)))
  const diff = round2(thisWeek - lastWeek)
  const inMonth = days.some((d) => d.date >= shift(weekStart, -7))

  const best = Math.max(1, ...days.map((d) => d.net))
  const parts = [
    { key: 'bolt', label: 'Bolt', value: totals.bolt },
    { key: 'grab', label: 'Grab', value: totals.grab },
    { key: 'fuel', label: t('Minyak'), value: totals.fuel },
    { key: 'toll', label: t('Tol'), value: totals.toll },
  ]
  const whole = Math.max(1, income + costs)

  return (
    <div className="stack">
      <Top title="Driver" />
      <ErrorBanner />
      <MonthNav />

      <section className="drv-hero">
        <span className="drv-hero__label">{t('Bersih Bolt & Grab')}</span>
        <div className={`drv-hero__num${totals.net < 0 ? ' neg' : ''}`}>
          <small>{totals.net < 0 ? '−RM' : 'RM'}</small>
          {fmt(totals.net).split('.')[0]}
          <span className="drv-hero__cents">.{fmt(totals.net).split('.')[1]}</span>
        </div>
        <div className="drv-hero__chips">
          <span>{t('{n} hari drive', { n: activeDays })}</span>
          <span>{t('purata {amount}/hari', { amount: money(perDay) })}</span>
          {carLoan > 0 ? (
            <span className={totals.net - carLoan < 0 ? 'neg' : ''}>
              {t('Lepas loan kereta {a}', { a: money(round2(totals.net - carLoan)) })}
            </span>
          ) : null}
        </div>
      </section>

      <div className="card drv-split">
        <div className="drv-split__bar" aria-hidden="true">
          {parts.map((p) =>
            p.value > 0 ? <span key={p.key} className={`drv-c--${p.key}`} style={{ flexGrow: p.value / whole }} /> : null,
          )}
        </div>
        <div className="drv-split__grid">
          {parts.map((p, i) => (
            <div key={p.key}>
              <span>
                <i className={`drv-c--${p.key}`} />
                {p.label}
              </span>
              <strong className={i < 2 ? 'in' : ''}>
                {i < 2 ? '' : '−'}
                {money(p.value)}
              </strong>
            </div>
          ))}
        </div>
        <div className="drv-split__total">
          {t('Income')} {money(income)} · {t('Kos')} −{money(costs)}
        </div>
      </div>

      <div className="card drv-week">
        <div className="drv-week__head">
          <div>
            <span className="drv-week__label">{t('Minggu ni')}</span>
            <strong className={thisWeek < 0 ? 'neg' : ''}>{money(thisWeek)}</strong>
          </div>
          {inMonth ? (
            <span className={`drv-week__delta ${diff >= 0 ? 'up' : 'down'}`}>
              {diff >= 0 ? '▲' : '▼'} {money(Math.abs(diff))}
              <small>{t('vs minggu lepas')}</small>
            </span>
          ) : null}
        </div>
        <div className="drv-week__bars">
          {weekDays.map((d) => (
            <div key={d.date} className={`drv-week__day${d.date === today ? ' is-today' : ''}${d.future ? ' is-future' : ''}`}>
              <div className="drv-week__track">
                <span className={d.net < 0 ? 'neg' : ''} style={{ height: `${d.net ? Math.max(6, (Math.abs(d.net) / weekTop) * 100) : 0}%` }} />
              </div>
              <span className="drv-week__amt">{d.net ? Math.round(d.net) : ''}</span>
              <span className="drv-week__dow">{t(d.label)}</span>
            </div>
          ))}
        </div>
        {weekStart.slice(0, 7) !== today.slice(0, 7) ? <p className="small faint">{t('Hari dari bulan lepas dalam minggu ni tak dikira.')}</p> : null}
      </div>

      <span className="section-title">{t('Ikut hari')}</span>
      {days.length ? (
        <div className="card card--flush">
          <div className="list">
            {days.map((d) => {
              const dt = new Date(`${d.date}T00:00:00Z`)
              return (
                <div key={d.date} className="row drv-row">
                  <span className="drv-row__date">
                    <b>{dt.getUTCDate()}</b>
                    <small>{t(WEEK[(dt.getUTCDay() + 6) % 7])}</small>
                  </span>
                  <span className="row__main">
                    <span className="row__title" style={{ display: 'block' }}>
                      {dayLabel(d.date)}
                    </span>
                    <span className="row__meta" style={{ display: 'block' }}>
                      {d.bolt + d.grab > 0
                        ? t('Bolt {bolt} · Grab {grab} · kos {cost}', { bolt: money(d.bolt), grab: money(d.grab), cost: money(d.fuel + d.toll) })
                        : t('Kos sahaja {cost}', { cost: money(d.fuel + d.toll) })}
                    </span>
                    {d.net > 0 ? (
                      <span className="drv-row__bar">
                        <span style={{ width: `${(d.net / best) * 100}%` }} />
                      </span>
                    ) : null}
                  </span>
                  <span className={`row__right ${d.net >= 0 ? 'in' : 'neg'}`}>{money(d.net)}</span>
                </div>
              )
            })}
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
