import { useState } from 'react'
import { catMeta } from './meta'
import { money } from './ui'
import { t } from './i18n'

export interface Slice {
  id: string
  label: string
  amount: number
}

const R = 70
const C = 2 * Math.PI * R

/** Spending donut with top-3 legend and an expandable "N lagi". */
export function SpendDonut({ slices, total }: { slices: Slice[]; total: number }) {
  const [expanded, setExpanded] = useState(false)
  const top = slices.slice(0, 3)
  const rest = slices.slice(3)
  const restSum = rest.reduce((s, x) => s + x.amount, 0)
  const pct = (n: number) => (total > 0 ? Math.round((n / total) * 100) : 0)

  const ring: { color: string; amount: number; key: string }[] = [
    ...top.map((s) => ({ color: catMeta(s.id).tone, amount: s.amount, key: s.id })),
    ...(restSum > 0 ? [{ color: '#48484a', amount: restSum, key: 'rest' }] : []),
  ]
  let offset = 0
  const gap = ring.length > 1 ? 3 : 0

  return (
    <div>
      <div className="donut">
        <svg viewBox="0 0 180 180" className="donut__svg" aria-hidden="true">
          <circle cx="90" cy="90" r={R} fill="none" stroke="#2a2a2e" strokeWidth="16" />
          {total > 0
            ? ring.map((seg) => {
                const len = (seg.amount / total) * C
                const el = (
                  <circle
                    key={seg.key}
                    cx="90"
                    cy="90"
                    r={R}
                    fill="none"
                    stroke={seg.color}
                    strokeWidth="16"
                    strokeDasharray={`${Math.max(0, len - gap)} ${C}`}
                    strokeDashoffset={-offset}
                    transform="rotate(-90 90 90)"
                  />
                )
                offset += len
                return el
              })
            : null}
          <text x="90" y="82" textAnchor="middle" className="donut__cap">
            {t('Belanja')}
          </text>
          <text x="90" y="104" textAnchor="middle" className="donut__val">
            {money(total)}
          </text>
        </svg>
        <div className="donut__legend">
          {top.map((s) => (
            <div key={s.id} className="legend">
              <span className="legend__dot" style={{ background: catMeta(s.id).tone }} />
              <span className="legend__label">{s.label}</span>
              <span className="legend__pct">{pct(s.amount)}%</span>
            </div>
          ))}
          {rest.length ? (
            <button type="button" className="legend legend--btn" onClick={() => setExpanded(!expanded)}>
              <span className="legend__dot" style={{ background: '#48484a' }} />
              <span className="legend__label">
                {t('{n} lagi', { n: rest.length })} {expanded ? '⌃' : '⌄'}
              </span>
              <span className="legend__pct">{pct(restSum)}%</span>
            </button>
          ) : null}
        </div>
      </div>
      {expanded ? (
        <div style={{ marginTop: 12 }}>
          {rest.map((s) => (
            <div key={s.id} className="kv small">
              <span className="muted">
                <span className="legend__dot" style={{ background: catMeta(s.id).tone, display: 'inline-block', marginRight: 8 }} />
                {s.label}
              </span>
              <span>
                {money(s.amount)} · {pct(s.amount)}%
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}
