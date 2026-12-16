import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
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
import { useAiAvailable } from '../scan'
import { billDue, loanNextDue, useGoals } from '../goals'
import { nowParts } from '../time'
import { cardColor, WalletCard } from '../WalletCard'

const HIDE_KEY = 'sidecash-hide-balance'

/** Bills and instalments due in the next 3 days (or overdue this month) and not yet paid. */
function DueSoon() {
  const g = useGoals()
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
  const { balances, transactions, reportTransactions, feed, reviewCount, month, setMonth } = useLedger()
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
  const [drag, setDrag] = useState(0)
  const [dragging, setDragging] = useState(false)
  // Deck position as a float (1.4 = 40% of the way from card 1 to card 2), animated frame by frame.
  const [pos, setPos] = useState(0)
  const [moving, setMoving] = useState(false)
  const posRef = useRef(0)
  const dragRef = useRef(0)
  const raf = useRef(0)
  useEffect(() => () => cancelAnimationFrame(raf.current), [])
  const gesture = useRef<{ x: number; y: number; t: number; axis: 'x' | 'y' | null } | null>(null)
  const deckRef = useRef<HTMLDivElement>(null)

  const visible = balances.filter((b) => !b.archived)
  const total = visible.filter((b) => b.in_total !== false).reduce((s, b) => s + b.balance, 0)
  const current = visible[Math.min(index, visible.length - 1)]
  const totals = useMemo(() => monthTotals(reportTransactions), [reportTransactions])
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

  // Swipe: the front card follows the finger, the next card grows in behind it.
  // No wrap-around: at the first/last card the drag resists like a rubber band.
  function onPointerDown(e: React.PointerEvent) {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    gesture.current = { x: e.clientX, y: e.clientY, t: performance.now(), axis: null }
    if (moving) {
      // Catch the card mid-glide: it stays where it is and follows the finger from there.
      cancelAnimationFrame(raf.current)
      setMoving(false)
      setIndex(Math.round(posRef.current))
    }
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
        setDragging(true)
        ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
      }
    }
    if (g.axis !== 'x') return
    const atEdge = (index === 0 && dx > 0) || (index === last && dx < 0)
    // The card follows the finger a little slower than the finger moves, which reads calmer.
    dragRef.current = atEdge ? dx * 0.2 : dx * 0.85
    setDrag(dragRef.current)
  }
  function onPointerUp(e: React.PointerEvent) {
    const g = gesture.current
    gesture.current = null
    if (!g || g.axis !== 'x') return
    const dx = e.clientX - g.x
    const velocity = dx / Math.max(1, performance.now() - g.t) // px per ms
    // Deliberate swipes only: drag past ~35% of the card, or a clear flick that also travelled 60px.
    const threshold = width() * 0.35
    const flick = Math.abs(dx) > 60 && Math.abs(velocity) > 0.9
    let target = index
    if ((dx < -threshold || (flick && dx < 0)) && index < last) target = index + 1
    else if ((dx > threshold || (flick && dx > 0)) && index > 0) target = index - 1
    // Start the glide from exactly where the finger left the card.
    const from = posRef.current - dragRef.current / width()
    dragRef.current = 0
    setDrag(0)
    setDragging(false)
    goTo(target, from)
  }

  /** Glide the deck to a card with a slow ease-in-out (no CSS jumps). */
  function goTo(target: number, from = posRef.current) {
    cancelAnimationFrame(raf.current)
    setIndex(target)
    const distance = Math.abs(target - from)
    if (distance < 0.001) {
      posRef.current = target
      setPos(target)
      return
    }
    // ~0.85s for one card, a little longer for jumps from the dots, gentler for a spring-back.
    const duration = target === Math.round(from) && distance < 0.5 ? 520 : Math.min(1300, 850 + (distance - 1) * 200)
    const start = performance.now()
    const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2) // easeInOutCubic
    setMoving(true)
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration)
      const p = from + (target - from) * ease(t)
      posRef.current = p
      setPos(p)
      if (t < 1) raf.current = requestAnimationFrame(step)
      else setMoving(false)
    }
    raf.current = requestAnimationFrame(step)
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
      <DueSoon />

      <div className="hero">
        <div>
          <div className="hero__label">
            {t('Jumlah baki')}
            <button type="button" className="eye" onClick={toggleHidden} aria-label={hidden ? t('Tunjuk baki') : t('Sorok baki')}>
              <Icon name={hidden ? 'eyeOff' : 'eye'} size={16} />
            </button>
          </div>
          <div className={`hero__num${total < 0 ? ' neg' : ''}`}>
            {hidden ? (
              'RM ••••'
            ) : (
              <>
                <small>{total < 0 ? '−RM' : 'RM'}</small>
                {Math.floor(Math.abs(round2(total))).toLocaleString('en-MY')}
                <span className="hero__cents">.{Math.abs(round2(total)).toFixed(2).split('.')[1]}</span>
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
        className={`deck${dragging || moving ? ' dragging' : ''}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        {visible.map((b, i) => {
          // rel: 0 = front, 1/2 = stacked behind, <0 = already swiped away to the left.
          const rel = i - pos - drag / width()
          const front = i === index
          const w = width()
          let layer: CSSProperties
          if (rel < 0) {
            layer = {
              transform: `translateX(${rel * w * 1.08}px) rotate(${rel * 6}deg)`,
              opacity: Math.max(0, 1 + rel * 1.2),
              zIndex: count + 1,
              pointerEvents: 'none',
            }
          } else {
            // Cards waiting behind peek out on the left as coloured edges (wallet stack).
            const r = Math.min(rel, 3)
            layer = {
              transform: `translateX(${-r * 13}px) scale(${1 - r * 0.07})`,
              zIndex: count - i,
              opacity: rel > 2.6 ? 0 : 1,
              pointerEvents: front ? undefined : 'none',
            }
          }
          const m = perAccount.get(b.id) ?? { income: 0, spent: 0 }
          return (
            <WalletCard
              key={b.id}
              account={b}
              big
              hidden={hidden}
              className="acard"
              ariaHidden={!front}
              style={layer}
              onClick={() => !front && !dragging && !moving && goTo(i)}
              onBalance={(e) => {
                if (!front || dragging) return
                e.stopPropagation()
                setFixing(b.id)
              }}
              extra={
                b.type === 'investment' ? (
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
    </div>
  )
}
