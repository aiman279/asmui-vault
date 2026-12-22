import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { displayName } from '../../lib/sb'
import { useEntry } from '../EntrySheet'
import { FeedRow } from '../FeedList'
import { Icon, type IconName } from '../icons'
import { monthTotals, round2 } from '../stats'
import { monthKeyNow, monthLabel } from '../time'
import { ErrorBanner, LedgerGate, money } from '../ui'
import { useLedger } from '../useLedger'
import { lang, t } from '../i18n'
import { ReconcileSheet } from '../Reconcile'
import { balanceCheckDue } from '../balanceCheck'
import { useAiAvailable } from '../scan'
import { billDue, loanNextDue, monthPlan, useGoals, type GoalsApi } from '../goals'
import { StillYoursMini } from '../StillYours'
import { nowParts } from '../time'
import { cardColor, WalletCard } from '../WalletCard'
import { useQrIds } from '../qr'
import { QrViewer } from '../QrViewer'

const HIDE_KEY = 'sidecash-hide-balance'

/** Bills and instalments due in the next 3 days (or overdue this month) and not yet paid. */
function DueSoon({ g }: { g: GoalsApi }) {
  const today = nowParts().date
  const until = new Date(Date.parse(`${today}T00:00:00Z`) + 3 * 864e5).toISOString().slice(0, 10)
  const month = today.slice(0, 7)
  const items = [
    ...g.bills
      .filter((b) => !g.billPayments.some((p) => p.bill_id === b.id))
      .map((b) => ({ id: b.id, name: b.name, amount: b.amount, due: billDue(b) })),
    ...g.loans
      .filter((l) => l.monthly_payment > 0)
      .map((l) => {
        const paid = g.loanPayments.some((p) => p.loan_id === l.id && p.month === month)
        return { id: l.id, name: l.name, amount: l.monthly_payment as number | null, due: loanNextDue(l, paid) ?? '' }
      })
      .filter((x) => x.due && !(x.due.slice(0, 7) === month && g.loanPayments.some((p) => p.loan_id === x.id && p.month === month))),
  ]
    .filter((x) => x.due && x.due.slice(0, 7) <= month && x.due <= until)
    .sort((a, b) => a.due.localeCompare(b.due))
  if (g.error || !items.length) return null
  const label = (d: string) =>
    d < today
      ? t('Lewat')
      : d === today
        ? t('Hari ni')
        : d === new Date(Date.parse(`${today}T00:00:00Z`) + 864e5).toISOString().slice(0, 10)
          ? t('Esok')
          : new Date(`${d}T00:00:00`).toLocaleDateString(lang === 'en' ? 'en-MY' : 'ms-MY', { weekday: 'short', day: 'numeric' })
  return (
    <Link to="/goals" className="card due-card">
      <div className="due-card__head">
        <Icon name="bell" size={16} />
        <span>{t('Due tak lama lagi')}</span>
        <b>{money(items.reduce((s, x) => s + (x.amount ?? 0), 0))}</b>
      </div>
      {items.map((x) => (
        <div key={x.id} className="due-card__row">
          <span className={x.due < today ? 'neg' : 'muted'}>{label(x.due)}</span>
          <span style={{ flex: 1 }}>{x.name}</span>
          <span>{x.amount != null ? money(x.amount) : t('Berubah')}</span>
        </div>
      ))}
    </Link>
  )
}

export function HomePage() {
  return (
    <LedgerGate>
      <HomeInner />
    </LedgerGate>
  )
}

function HomeInner() {
  const { accounts, balances, transactions, reportTransactions, feed, reviewCount, month, setMonth } = useLedger()
  const open = useEntry()
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(HIDE_KEY) === '1'
    } catch {
      return false
    }
  })
  const [index, setIndex] = useState(0)
  const [fixing, setFixing] = useState<string | null>(null)
  const ai = useAiAvailable()
  // Deck position as a float (1.4 = 40% of the way from card 1 to card 2). It is painted straight onto
  // the cards' style every frame (no React render per frame), and moved by a spring so a flick carries on
  // at the finger's speed and settles softly.
  const posRef = useRef(0)
  const velRef = useRef(0) // cards per second
  const raf = useRef(0)
  const busy = useRef(false) // dragging or springing
  const cardEls = useRef<(HTMLDivElement | null)[]>([])
  useEffect(() => () => cancelAnimationFrame(raf.current), [])
  const gesture = useRef<{ x: number; y: number; axis: 'x' | 'y' | null; startPos: number; samples: { x: number; t: number }[] } | null>(null)
  const deckRef = useRef<HTMLDivElement>(null)

  const visible = balances.filter((b) => !b.archived)
  const total = visible.filter((b) => b.in_total !== false).reduce((s, b) => s + b.balance, 0)
  const current = visible[Math.min(index, visible.length - 1)]
  const totals = useMemo(() => monthTotals(reportTransactions), [reportTransactions])
  const g = useGoals()
  const qr = useQrIds()
  const [qrOpen, setQrOpen] = useState<string | null>(null)
  const plan = useMemo(
    () => monthPlan(g, new Set(balances.filter((b) => b.in_total === false).map((b) => b.id))),
    [g, balances],
  )
  const name = displayName()

  const perAccount = useMemo(() => {
    const map = new Map<string, { income: number; spent: number }>()
    for (const t of transactions) {
      if (t.exclude_from_reports || !t.account_id) continue
      const m = map.get(t.account_id) ?? { income: 0, spent: 0 }
      if (t.type === 'income') m.income += t.amount
      else m.spent += t.amount
      map.set(t.account_id, m)
    }
    return map
  }, [transactions])

  const recent = useMemo(() => {
    if (!current) return []
    return feed
      .filter((i) =>
        i.kind === 'tx'
          ? i.tx.account_id === current.id
          : i.transfer.from_account_id === current.id || i.transfer.to_account_id === current.id,
      )
      .slice(0, 6)
  }, [feed, current])

  function toggleHidden() {
    setHidden((h) => {
      try {
        localStorage.setItem(HIDE_KEY, h ? '0' : '1')
      } catch {
        /* ignore */
      }
      return !h
    })
  }

  const count = visible.length
  const last = Math.max(0, count - 1)
  const width = () => deckRef.current?.offsetWidth || 320

  /** Put every card where the deck position says, straight on the DOM. */
  const paint = useCallback(
    (p: number) => {
      const w = deckRef.current?.offsetWidth || 320
      cardEls.current.forEach((el, i) => {
        if (!el) return
        const rel = i - p
        if (rel < 0) {
          // Swiped away: slides fully off to the left, staying solid (no see-through ghosting).
          const k = Math.max(rel, -1.2)
          el.style.transform = `translate3d(${k * (w + 48)}px, ${-k * k * 10}px, 0) rotate(${k * 5}deg)`
          el.style.opacity = '1'
          el.style.zIndex = String(count + 2)
          el.style.visibility = rel < -1.15 ? 'hidden' : 'visible'
        } else {
          // Waiting behind: coloured edges peek out on the left, and grow smoothly into the front.
          const r = Math.min(rel, 3)
          el.style.transform = `translate3d(${-r * 13}px, 0, 0) scale(${1 - r * 0.07})`
          el.style.opacity = rel > 2.6 ? String(Math.max(0, 3.2 - rel) / 0.6) : '1'
          el.style.zIndex = String(count - i)
          el.style.visibility = rel > 3.2 ? 'hidden' : 'visible'
        }
        el.style.pointerEvents = Math.abs(rel) < 0.5 ? 'auto' : 'none'
      })
    },
    [count],
  )

  // After any render (new data, index change) the cards are painted again from the live position.
  useLayoutEffect(() => paint(posRef.current))

  function finish() {
    busy.current = false
    deckRef.current?.classList.remove('dragging')
  }

  /** Spring the deck to a card, starting from the current speed (critically damped: no bounce). */
  function springTo(target: number) {
    cancelAnimationFrame(raf.current)
    setIndex(target)
    busy.current = true
    deckRef.current?.classList.add('dragging')
    const stiffness = 90 // lower = slower, calmer glide
    const damping = 2 * Math.sqrt(stiffness) // critical damping
    let last = performance.now()
    const step = (now: number) => {
      const dt = Math.min(0.032, (now - last) / 1000)
      last = now
      const x = posRef.current
      const v = velRef.current + (-stiffness * (x - target) - damping * velRef.current) * dt
      velRef.current = v
      posRef.current = x + v * dt
      if (Math.abs(posRef.current - target) < 0.0008 && Math.abs(v) < 0.01) {
        posRef.current = target
        velRef.current = 0
        paint(target)
        finish()
        return
      }
      paint(posRef.current)
      raf.current = requestAnimationFrame(step)
    }
    raf.current = requestAnimationFrame(step)
  }

  function goTo(target: number) {
    velRef.current = 0
    springTo(Math.max(0, Math.min(last, target)))
  }

  function onPointerDown(e: React.PointerEvent) {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    // Catch the deck mid-glide: it stops where it is and follows the finger from there.
    cancelAnimationFrame(raf.current)
    gesture.current = { x: e.clientX, y: e.clientY, axis: null, startPos: posRef.current, samples: [{ x: e.clientX, t: e.timeStamp }] }
  }
  function onPointerMove(e: React.PointerEvent) {
    const g = gesture.current
    if (!g) return
    const dx = e.clientX - g.x
    const dy = e.clientY - g.y
    if (!g.axis) {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return
      g.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'
      if (g.axis === 'x') {
        busy.current = true
        deckRef.current?.classList.add('dragging')
        ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
      } else if (busy.current) {
        springTo(Math.round(posRef.current))
      }
    }
    if (g.axis !== 'x') return
    g.samples.push({ x: e.clientX, t: e.timeStamp })
    if (g.samples.length > 6) g.samples.shift()
    // The card follows the finger 1:1; past the first/last card it resists like a rubber band.
    let p = g.startPos - dx / width()
    if (p < 0) p = p * 0.25
    if (p > last) p = last + (p - last) * 0.25
    posRef.current = p
    paint(p)
  }
  function onPointerUp(e: React.PointerEvent) {
    const g = gesture.current
    gesture.current = null
    if (!g) return
    if (g.axis !== 'x') {
      if (busy.current) springTo(Math.round(posRef.current))
      return
    }
    // Finger speed over the last ~100 ms, in cards per second.
    const first = g.samples.find((s) => e.timeStamp - s.t < 100) ?? g.samples[0]
    const ms = Math.max(1, e.timeStamp - first.t)
    const pxPerMs = (e.clientX - first.x) / ms
    velRef.current = (-pxPerMs * 1000) / width()
    const p = posRef.current
    const base = g.startPos
    let target = Math.round(p)
    // A clear flick moves one card even if the drag was short; never more than one card per swipe.
    if (Math.abs(pxPerMs) > 0.35) target = pxPerMs < 0 ? Math.floor(base) + 1 : Math.ceil(base) - 1
    target = Math.max(0, Math.min(last, Math.max(Math.round(base) - 1, Math.min(Math.round(base) + 1, target))))
    springTo(target)
  }

  const fmt = (n: number) => (hidden ? 'RM ••••' : money(n))
  const tiles: { to: string; icon: IconName; label: string; badge?: number }[] = [
    { to: '/driver', icon: 'steering', label: 'Driver' },
    { to: '/insights', icon: 'trend', label: t('Laporan') },
    { to: '/akaun', icon: 'landmark', label: t('Akaun') },
    { to: '/travel', icon: 'plane', label: t('Travel') },
  ]

  return (
    <div className="stack">
      <div className="top">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Link to="/more" className="avatar" aria-label={t('Nickname')}>
            {(name[0] ?? 'S').toUpperCase()}
          </Link>
          <span style={{ fontSize: '1.15rem', fontWeight: 600 }}>{t('Hi, {name}', { name: name || t('kau') })}</span>
        </div>
        <Link to="/semak" className="round-btn" aria-label="Notification">
          <Icon name="bell" size={20} />
          {reviewCount > 0 ? (
            <span className="badge" style={{ top: -2, right: -2 }}>
              {reviewCount}
            </span>
          ) : null}
        </Link>
      </div>

      <ErrorBanner />
      <DueSoon g={g} />

      <div className="home-hero">
        <div>
          <div className="home-hero__label">
            {t('Jumlah baki')}
            <button type="button" className="eye" onClick={toggleHidden} aria-label={hidden ? t('Tunjuk baki') : t('Sorok baki')}>
              <Icon name={hidden ? 'eyeOff' : 'eye'} size={16} />
            </button>
          </div>
          <div className={`home-hero__num${total < 0 ? ' neg' : ''}`}>
            {hidden ? (
              'RM ••••'
            ) : (
              <>
                <small>{total < 0 ? '−RM' : 'RM'}</small>
                {Math.floor(Math.abs(round2(total))).toLocaleString('en-MY')}
                <span className="home-hero__cents">.{Math.abs(round2(total)).toFixed(2).split('.')[1]}</span>
              </>
            )}
          </div>
        </div>
        <Link to="/akaun" className="mini-stack" aria-label={t('Urus akaun')}>
          {visible.slice(0, 4).map((b, i) => (
            <span key={b.id} style={{ background: cardColor(b), right: i * 9, zIndex: 4 - i, height: 56 - i * 6 }} />
          ))}
        </Link>
      </div>

      {!g.error && !g.loading ? <StillYoursMini plan={plan} hidden={hidden} /> : null}

      {balanceCheckDue() ? (
        <Link to="/baki" className="card bc-nudge">
          <Icon name="check" size={18} />
          <span>
            <b>{t('Semak baki minggu ni')}</b>
            <small>{t('1 minit: banding dengan app bank supaya baki tak lari')}</small>
          </span>
          <Icon name="chevron" size={16} />
        </Link>
      ) : null}

      <div className="quick">
        <button type="button" onClick={() => open({ mode: 'new', kind: 'expense' })}>
          <span style={{ color: 'var(--red)' }}>↑</span> {t('Keluar')}
        </button>
        <button type="button" onClick={() => open({ mode: 'new', kind: 'income' })}>
          <span style={{ color: 'var(--green)' }}>↓</span> {t('Masuk')}
        </button>
        <button type="button" onClick={() => open({ mode: 'new', kind: 'transfer' })}>
          <Icon name="transfer" size={16} /> Transfer
        </button>
        {qr.ids.size ? (
          <button type="button" onClick={() => setQrOpen(visible.find((b) => qr.ids.has(b.id))?.id ?? '')}>
            <Icon name="qr" size={16} /> QR
          </button>
        ) : null}
        {ai ? <label className="quick__btn">
          <Icon name="camera" size={16} /> {t('Scan resit')}
          <input
            type="file"
            accept="image/*"
            capture="environment"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) open({ mode: 'new', kind: 'expense', scanFile: file })
            }}
          />
        </label> : null}
      </div>

      <div className="stat-strip">
        <div>
          <span>{month === monthKeyNow() ? t('Masuk bulan ni') : `${t('Masuk')} · ${monthLabel(month)}`}</span>
          <strong className="in">{fmt(totals.income)}</strong>
        </div>
        <div>
          <span>{month === monthKeyNow() ? t('Keluar bulan ni') : `${t('Keluar')} · ${monthLabel(month)}`}</span>
          <strong className="out">{fmt(totals.expense)}</strong>
        </div>
        <div>
          <span>{t('Bersih')}</span>
          <strong className={totals.net < 0 ? 'out' : ''}>{fmt(totals.net)}</strong>
        </div>
      </div>

      <div
        ref={deckRef}
        className="deck"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        {visible.map((b, i) => {
          const front = i === index
          const m = perAccount.get(b.id) ?? { income: 0, spent: 0 }
          return (
            <WalletCard
              key={b.id}
              ref={(el) => {
                cardEls.current[i] = el
              }}
              account={b}
              big
              hidden={hidden}
              className="acard"
              ariaHidden={!front}
              onClick={() => !front && !busy.current && goTo(i)}
              onBalance={(e) => {
                if (!front || busy.current) return
                e.stopPropagation()
                setFixing(b.id)
              }}
              extra={
                qr.ids.has(b.id) ? (
                  <button
                    type="button"
                    className="wcard__btn wcard__btn--icon"
                    aria-label={`QR ${b.name}`}
                    onClick={(e) => {
                      e.stopPropagation()
                      setQrOpen(b.id)
                    }}
                  >
                    <Icon name="qr" size={18} />
                  </button>
                ) : b.type === 'investment' ? (
                  <button
                    type="button"
                    className="wcard__btn"
                    onClick={(e) => {
                      e.stopPropagation()
                      open({ mode: 'new', kind: 'income', accountId: b.id, category: 'caruman_kwsp', note: t('Caruman KWSP') })
                    }}
                  >
                    {t('+ Caruman')}
                  </button>
                ) : null
              }
              foot={
                <span className="wcard__flow">
                  <span>↓ {fmt(round2(m.income))}</span>
                  <span>↑ {fmt(round2(m.spent))}</span>
                </span>
              }
            />
          )
        })}
      </div>

      <div className="dots">
        {visible.map((b, i) => (
          <button key={b.id} type="button" className={i === index ? 'on' : ''} onClick={() => goTo(i)} aria-label={b.name} />
        ))}
        <Link to="/akaun" className="dots__add" aria-label={t('Urus akaun')}>
          +
        </Link>
      </div>

      <div className="tiles">
        {tiles.map((t) => (
          <Link key={t.to} to={t.to} className="tile">
            <Icon name={t.icon} size={22} />
            <span>{t.label}</span>
            {t.badge ? (
              <span className="badge" style={{ top: 8, right: 10 }}>
                {t.badge}
              </span>
            ) : null}
          </Link>
        ))}
      </div>

      <div className="card card--flush">
        <div className="top" style={{ padding: '6px 16px 2px', minHeight: 40 }}>
          <strong style={{ fontSize: '1.05rem' }}>{t('Terkini')}{current ? ` · ${current.name}` : ''}</strong>
          {month === monthKeyNow() ? (
            <Link to={current ? `/tx?account=${current.id}` : '/tx'} className="link">
              {t('Lihat semua')}
            </Link>
          ) : (
            <button type="button" className="link" onClick={() => setMonth(monthKeyNow())}>
              {t('Ke {month}', { month: monthLabel(monthKeyNow()) })}
            </button>
          )}
        </div>
        {recent.length ? (
          <div className="list">
            {recent.map((r) => (
              <FeedRow key={r.kind === 'tx' ? r.tx.id : r.transfer.id} item={r} />
            ))}
          </div>
        ) : (
          <div className="empty">{t('Belum ada transaksi bulan ni.')}</div>
        )}
      </div>
      {fixing ? <ReconcileSheet accountId={fixing} onClose={() => setFixing(null)} /> : null}
      {qrOpen !== null ? (
        <QrViewer
          accounts={visible.map((b) => accounts.find((a) => a.id === b.id)).filter((a): a is NonNullable<typeof a> => Boolean(a))}
          startId={qrOpen}
          onClose={() => setQrOpen(null)}
        />
      ) : null}
    </div>
  )
}
