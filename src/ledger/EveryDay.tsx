// "Every day" card for Reports: today's spending, the last 7 days as bars, a month calendar and a day list.
import { useMemo, useState } from 'react'
import { FeedRow } from './FeedList'
import { lang, t } from './i18n'
import { round2 } from './stats'
import { localParts, monthKeyNow, nowParts, shiftMonth } from './time'
import type { Transaction } from './types'
import { money, Sheet } from './ui'
import { useLedger } from './useLedger'

type Lite = Pick<Transaction, 'type' | 'amount' | 'occurred_at' | 'refund_of'>
type Mode = 'out' | 'net'
interface Day {
  out: number
  in: number
}

const LOCALE = lang === 'en' ? 'en-MY' : 'ms-MY'
const dayDate = (d: string) => new Date(`${d}T00:00:00Z`)
const addDays = (d: string, n: number) => new Date(dayDate(d).getTime() + n * 864e5).toISOString().slice(0, 10)
const weekdayLetter = (d: string) => dayDate(d).toLocaleDateString(LOCALE, { weekday: 'narrow', timeZone: 'UTC' })
const longDay = (d: string) => dayDate(d).toLocaleDateString(LOCALE, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const monthTitle = (m: string) => dayDate(`${m}-01`).toLocaleDateString(LOCALE, { month: 'long', year: 'numeric', timeZone: 'UTC' })
const daysIn = (m: string) => {
  const [y, mo] = m.split('-').map(Number)
  return new Date(Date.UTC(y, mo, 0)).getUTCDate()
}
const signed = (n: number) => (n < 0 ? `−${money(-n)}` : money(n))

export function EveryDay({ rows, firstMonth }: { rows: Lite[]; firstMonth: string }) {
  const [mode, setMode] = useState<Mode>('out')
  const [sheet, setSheet] = useState<'calendar' | 'list' | { day: string } | null>(null)
  const today = nowParts().date
  const month = monthKeyNow()

  const days = useMemo(() => {
    const map = new Map<string, Day>()
    for (const x of rows) {
      const d = localParts(x.occurred_at).date
      const cur = map.get(d) ?? { out: 0, in: 0 }
      if (x.type === 'income' && x.refund_of) cur.out -= x.amount
      else if (x.type === 'income') cur.in += x.amount
      else cur.out += x.amount
      map.set(d, cur)
    }
    return map
  }, [rows])

  const value = (d: string) => {
    const x = days.get(d)
    if (!x) return 0
    return round2(mode === 'out' ? x.out : x.in - x.out)
  }
  const week = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6))
  const max = Math.max(1, ...week.map((d) => Math.abs(value(d))))
  const dayOfMonth = Number(today.slice(8))
  const monthSum = round2(Array.from({ length: dayOfMonth }, (_, i) => value(`${month}-${String(i + 1).padStart(2, '0')}`)).reduce((s, v) => s + v, 0))
  const perDay = round2(monthSum / dayOfMonth)

  return (
    <div className="card everyday">
      <div className="everyday__top">
        <span className="everyday__kicker">{t('Setiap hari')}</span>
        <ModeToggle mode={mode} onChange={setMode} />
      </div>
      <span className="muted small">{mode === 'out' ? t('Belanja hari ni') : t('Bersih hari ni')}</span>
      <strong className={`everyday__big${mode === 'net' && value(today) < 0 ? ' neg' : ''}`}>{signed(value(today))}</strong>
      <span className="muted small">
        {t('Semalam {a} · {b} sehari bulan ni', { a: signed(value(addDays(today, -1))), b: signed(perDay) })}
      </span>

      <div className="everyday__bars">
        {week.map((d) => {
          const v = value(d)
          return (
            <button key={d} type="button" className={d === today ? 'on' : ''} onClick={() => setSheet({ day: d })} aria-label={longDay(d)}>
              <span className="everyday__track">
                <i className={v < 0 ? 'neg' : ''} style={{ height: `${Math.max(v ? 8 : 0, (Math.abs(v) / max) * 100)}%` }} />
              </span>
              <span className="everyday__day">{weekdayLetter(d)}</span>
            </button>
          )
        })}
      </div>

      <div className="everyday__btns">
        <button type="button" className="btn btn--light" onClick={() => setSheet('calendar')}>
          {t('Kalendar')}
        </button>
        <button type="button" className="btn" onClick={() => setSheet('list')}>
          {t('Semua hari')}
        </button>
      </div>

      {sheet === 'calendar' ? (
        <CalendarSheet value={value} mode={mode} setMode={setMode} firstMonth={firstMonth} onDay={(d) => setSheet({ day: d })} onClose={() => setSheet(null)} />
      ) : null}
      {sheet === 'list' ? <DaysSheet value={value} days={days} mode={mode} setMode={setMode} firstMonth={firstMonth} onDay={(d) => setSheet({ day: d })} onClose={() => setSheet(null)} /> : null}
      {sheet && typeof sheet === 'object' ? <DaySheet day={sheet.day} total={days.get(sheet.day)} onClose={() => setSheet(null)} /> : null}
    </div>
  )
}

function ModeToggle({ mode, onChange }: { mode: Mode; onChange: (m: Mode) => void }) {
  return (
    <div className="mini-seg">
      <button type="button" className={mode === 'out' ? 'on' : ''} onClick={() => onChange('out')}>
        {t('Keluar')}
      </button>
      <button type="button" className={mode === 'net' ? 'on' : ''} onClick={() => onChange('net')}>
        {t('Bersih')}
      </button>
    </div>
  )
}

function MonthHead({ m, setM, firstMonth }: { m: string; setM: (m: string) => void; firstMonth: string }) {
  const now = monthKeyNow()
  return (
    <div className="month-nav">
      <button type="button" disabled={m <= firstMonth} onClick={() => setM(shiftMonth(m, -1))} aria-label={t('Bulan sebelum')}>
        ‹
      </button>
      <strong>{monthTitle(m)}</strong>
      <button type="button" disabled={m >= now} onClick={() => setM(shiftMonth(m, 1))} aria-label={t('Bulan seterusnya')}>
        ›
      </button>
    </div>
  )
}

function monthDays(m: string): string[] {
  const now = nowParts().date
  return Array.from({ length: daysIn(m) }, (_, i) => `${m}-${String(i + 1).padStart(2, '0')}`).filter((d) => d <= now)
}

function MonthSummary({ m, value, mode, setMode }: { m: string; value: (d: string) => number; mode: Mode; setMode: (m: Mode) => void }) {
  const list = monthDays(m)
  const sum = round2(list.reduce((s, d) => s + value(d), 0))
  const quiet = list.filter((d) => !value(d)).length
  return (
    <div className="card everyday__sum">
      <div className="everyday__top">
        <span className="muted small">{mode === 'out' ? t('Belanja') : t('Bersih')}</span>
        <ModeToggle mode={mode} onChange={setMode} />
      </div>
      <strong className={`everyday__big${sum < 0 ? ' neg' : ''}`}>{signed(sum)}</strong>
      <span className="muted small">{t('{n} hari tiada belanja', { n: quiet })}</span>
    </div>
  )
}

function CalendarSheet({
  value,
  mode,
  setMode,
  firstMonth,
  onDay,
  onClose,
}: {
  value: (d: string) => number
  mode: Mode
  setMode: (m: Mode) => void
  firstMonth: string
  onDay: (d: string) => void
  onClose: () => void
}) {
  const [m, setM] = useState(monthKeyNow())
  const list = Array.from({ length: daysIn(m) }, (_, i) => `${m}-${String(i + 1).padStart(2, '0')}`)
  const lead = (dayDate(list[0]).getUTCDay() + 6) % 7 // Monday first
  const max = Math.max(1, ...list.map((d) => Math.abs(value(d))))
  const today = nowParts().date
  const heads = Array.from({ length: 7 }, (_, i) => weekdayLetter(addDays('2026-01-05', i))) // 5 Jan 2026 is a Monday
  return (
    <Sheet title={t('Kalendar')} onClose={onClose}>
      <div className="stack">
        <MonthHead m={m} setM={setM} firstMonth={firstMonth} />
        <MonthSummary m={m} value={value} mode={mode} setMode={setMode} />
        <div className="cal">
          {heads.map((h, i) => (
            <span key={`h${i}`} className="cal__head">
              {h}
            </span>
          ))}
          {Array.from({ length: lead }, (_, i) => (
            <span key={`b${i}`} />
          ))}
          {list.map((d) => {
            const v = value(d)
            const future = d > today
            const a = Math.min(1, Math.abs(v) / max)
            return (
              <button
                key={d}
                type="button"
                className={`cal__day${d === today ? ' today' : ''}`}
                disabled={future}
                onClick={() => onDay(d)}
                style={v ? { background: v < 0 ? `rgba(255,105,97,${0.15 + a * 0.6})` : `rgba(216,243,74,${0.12 + a * 0.7})`, color: a > 0.55 && v > 0 ? '#111' : undefined } : undefined}
              >
                {Number(d.slice(8))}
              </button>
            )
          })}
        </div>
      </div>
    </Sheet>
  )
}

function DaysSheet({
  value,
  days,
  mode,
  setMode,
  firstMonth,
  onDay,
  onClose,
}: {
  value: (d: string) => number
  days: Map<string, Day>
  mode: Mode
  setMode: (m: Mode) => void
  firstMonth: string
  onDay: (d: string) => void
  onClose: () => void
}) {
  const [m, setM] = useState(monthKeyNow())
  const [hideEmpty, setHideEmpty] = useState(false)
  const today = nowParts().date
  const list = monthDays(m)
    .reverse()
    .filter((d) => !hideEmpty || days.has(d))
  const label = (d: string) => (d === today ? t('Hari ini') : d === addDays(today, -1) ? t('Semalam') : longDay(d))
  return (
    <Sheet title={t('Semua hari')} onClose={onClose}>
      <div className="stack">
        <MonthHead m={m} setM={setM} firstMonth={firstMonth} />
        <MonthSummary m={m} value={value} mode={mode} setMode={setMode} />
        <label className="check">
          <input type="checkbox" checked={hideEmpty} onChange={(e) => setHideEmpty(e.target.checked)} />
          {t('Sorok hari kosong')}
        </label>
        <div className="card card--flush">
          <div className="list">
            {list.length === 0 ? <div className="empty">{t('Tiada rekod bulan ni.')}</div> : null}
            {list.map((d) => {
              const v = value(d)
              const x = days.get(d)
              return (
                <button key={d} type="button" className="row" onClick={() => onDay(d)}>
                  <span className="row__main">
                    <span className="row__title" style={{ display: 'block' }}>
                      {label(d)}
                    </span>
                    <span className="row__meta" style={{ display: 'block' }}>
                      {x ? t('Keluar {a} · masuk {b}', { a: money(round2(x.out)), b: money(round2(x.in)) }) : t('Tiada belanja')}
                    </span>
                  </span>
                  <span className={`row__right${v < 0 ? ' neg' : ''}`}>{v ? signed(v) : '—'}</span>
                </button>
              )
            })}
          </div>
        </div>
      </div>
    </Sheet>
  )
}

function DaySheet({ day, total, onClose }: { day: string; total?: Day; onClose: () => void }) {
  const { feed, month, setMonth } = useLedger()
  const items = feed.filter((i) => localParts(i.at).date === day)
  const inLedgerMonth = day.slice(0, 7) === month
  return (
    <Sheet title={longDay(day)} onClose={onClose}>
      <div className="stack">
        <div className="io">
          <div>
            <span>{t('Keluar')}</span>
            <strong className="neg">{money(round2(total?.out ?? 0))}</strong>
          </div>
          <div>
            <span>{t('Masuk')}</span>
            <strong className="in">{money(round2(total?.in ?? 0))}</strong>
          </div>
        </div>
        {inLedgerMonth ? (
          items.length ? (
            <div className="card card--flush">
              <div className="list">
                {items.map((r) => (
                  <FeedRow key={r.kind === 'tx' ? r.tx.id : r.transfer.id} item={r} />
                ))}
              </div>
            </div>
          ) : (
            <p className="muted small">{t('Tiada rekod hari ni.')}</p>
          )
        ) : (
          <button type="button" className="btn btn--block" onClick={() => setMonth(day.slice(0, 7))}>
            {t('Tunjuk rekod bulan ni')}
          </button>
        )}
      </div>
    </Sheet>
  )
}
