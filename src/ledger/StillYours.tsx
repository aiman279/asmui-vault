import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { MonthPlan } from './goals'
import { lang, t } from './i18n'
import { money } from './ui'

const LOCALE = lang === 'en' ? 'en-MY' : 'ms-MY'
const fmtDay = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString(LOCALE, { day: 'numeric', month: 'short' })

/** Bar: spent | still to pay | free, as shares of the money that came in this month. */
function PlanBar({ plan }: { plan: MonthPlan }) {
  const base = Math.max(plan.received, plan.spent + plan.planned, 1)
  const w = (n: number) => `${Math.max(0, Math.min(100, (n / base) * 100))}%`
  return (
    <div className="still__bar" aria-hidden>
      <span style={{ width: w(plan.spent), background: 'var(--red)' }} />
      <span style={{ width: w(plan.planned), background: '#ffb340' }} />
      <span style={{ width: w(Math.max(0, plan.still)), background: 'var(--green)' }} />
    </div>
  )
}

function Amount({ n, hidden }: { n: number; hidden?: boolean }) {
  if (hidden) return <>RM ••••</>
  return <>{n < 0 ? `−${money(-n)}` : money(n)}</>
}

/** Small card for Home: tap to open Goals. */
export function StillYoursMini({ plan, hidden }: { plan: MonthPlan; hidden?: boolean }) {
  return (
    <Link to="/goals" className="card still still--mini">
      <div className="still__head">
        <span className="still__label">{t('Masih milik kau bulan ni')}</span>
        <strong className={plan.still < 0 ? 'neg' : ''}>
          <Amount n={plan.still} hidden={hidden} />
        </strong>
      </div>
      <PlanBar plan={plan} />
      <span className="still__sub">
        {plan.planned > 0 ? t('{a} komitmen belum bayar', { a: hidden ? 'RM ••••' : money(plan.planned) }) : t('Semua komitmen bulan ni dah bayar')}
        {plan.expected > 0 ? ` · ${t('+{a} dijangka masuk', { a: hidden ? 'RM ••••' : money(plan.expected) })}` : ''}
      </span>
    </Link>
  )
}

/** Full card for Goals, with the breakdown and what is still to pay. */
export function StillYoursCard({ plan }: { plan: MonthPlan }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="card still">
      <span className="still__label">{t('Masih milik kau bulan ni')}</span>
      <strong className={`still__big${plan.still < 0 ? ' neg' : ''}`}>
        <Amount n={plan.still} />
      </strong>
      {plan.usedPct != null ? (
        <span className="still__sub">{t('{p}% duit masuk bulan ni dah dibelanja atau dicop', { p: plan.usedPct })}</span>
      ) : (
        <span className="still__sub">{t('Belum ada duit masuk bulan ni.')}</span>
      )}
      <PlanBar plan={plan} />
      <div className="still__rows">
        <div>
          <span>{t('Duit masuk')}</span>
          <b className="in">+{money(plan.received)}</b>
        </div>
        <div>
          <span>
            <i style={{ background: 'var(--red)' }} />
            {t('Dah belanja')}
          </span>
          <b>−{money(plan.spent)}</b>
        </div>
        <button type="button" onClick={() => setOpen((o) => !o)} disabled={!plan.items.length}>
          <span>
            <i style={{ background: '#ffb340' }} />
            {t('Komitmen belum bayar')} {plan.items.length ? (open ? '▴' : '▾') : ''}
          </span>
          <b>−{money(plan.planned)}</b>
        </button>
        {open
          ? plan.items.map((x) => (
              <div key={`${x.kind}-${x.name}`} className="still__item">
                <span>
                  {x.name} · {t('due {d}', { d: fmtDay(x.due) })}
                </span>
                <span>{money(x.amount)}</span>
              </div>
            ))
          : null}
        {plan.variable ? <p className="small faint">{t('{n} bil amaun berubah tak dikira (tiada amaun tetap).', { n: plan.variable })}</p> : null}
        {plan.expected > 0 ? (
          <div className="still__after">
            <span>{t('Lepas {list} masuk', { list: plan.pending.map((e) => e.name).join(', ') })}</span>
            <b>{plan.afterExpected < 0 ? `−${money(-plan.afterExpected)}` : money(plan.afterExpected)}</b>
          </div>
        ) : null}
      </div>
    </div>
  )
}
