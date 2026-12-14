import { useMemo, useRef, useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { getSession } from '../../lib/sb'
import { useEntry } from '../EntrySheet'
import { autoLogo, LogoTile } from '../BankPicker'
import { FeedRow } from '../FeedList'
import { Icon, type IconName } from '../icons'
import { accountMeta } from '../meta'
import { round2 } from '../stats'
import { monthKeyNow, monthLabel } from '../time'
import type { AccountBalance } from '../types'
import { ErrorBanner, LedgerGate, money } from '../ui'
import { useLedger } from '../useLedger'
import { t } from '../i18n'

const HIDE_KEY = 'sidecash-hide-balance'

// Brand-ish colour per account name (falls back to account type).
function accountColor(b: AccountBalance): string {
  const n = b.name.toLowerCase()
  if (n.includes('cimb')) return '#d2232a'
  if (n.includes('aeon')) return '#b5179e'
  if (n.includes('maybank') || n.includes('mae')) return '#f2b705'
  if (n.includes('tng') || n.includes('touch')) return '#1f6feb'
  if (n.includes('bsn')) return '#2a9d8f'
  if (n.includes('rhb')) return '#1d4ed8'
  if (n.includes('public')) return '#c1121f'
  if (n.includes('kwsp') || n.includes('epf')) return '#0f9d58'
  if (n.includes('asb')) return '#e0a100'
  return accountMeta(b.type).tone
}

const TYPE_LABEL: Record<string, string> = { bank: 'Bank', ewallet: 'E-wallet', cash: t('Tunai'), credit: t('Kad kredit'), investment: t('Simpanan') }

export function HomePage() {
  return (
    <LedgerGate>
      <HomeInner />
    </LedgerGate>
  )
}

function HomeInner() {
  const { balances, transactions, feed, reviewCount, month, setMonth } = useLedger()
  const open = useEntry()
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(HIDE_KEY) === '1'
    } catch {
      return false
    }
  })
  const [index, setIndex] = useState(0)
  const [drag, setDrag] = useState(0)
  const startX = useRef<number | null>(null)

  const visible = balances.filter((b) => !b.archived)
  const total = visible.filter((b) => b.in_total !== false).reduce((s, b) => s + b.balance, 0)
  const current = visible[Math.min(index, visible.length - 1)]
  const name = (getSession()?.user.email ?? '').split('@')[0]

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
  const go = (delta: number) => count && setIndex((i) => (i + delta + count) % count)

  function onTouchStart(e: React.TouchEvent) {
    startX.current = e.touches[0].clientX
  }
  function onTouchMove(e: React.TouchEvent) {
    if (startX.current !== null) setDrag(e.touches[0].clientX - startX.current)
  }
  function onTouchEnd() {
    if (drag < -50) go(1)
    else if (drag > 50) go(-1)
    startX.current = null
    setDrag(0)
  }

  const fmt = (n: number) => (hidden ? 'RM ••••' : money(n))
  const tiles: { to: string; icon: IconName; label: string; badge?: number }[] = [
    { to: '/driver', icon: 'steering', label: 'Driver' },
    { to: '/semak', icon: 'bell', label: t('Semak'), badge: reviewCount },
    { to: '/akaun', icon: 'landmark', label: t('Akaun') },
    { to: '/peraturan', icon: 'sliders', label: t('Peraturan') },
  ]

  return (
    <div className="stack">
      <div className="top">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span className="avatar">{(name[0] ?? 'S').toUpperCase()}</span>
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

      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '0 2px' }}>
        <span className="muted">{t('Jumlah baki')}</span>
        <strong style={{ fontSize: '1.2rem', fontVariantNumeric: 'tabular-nums' }}>{fmt(round2(total))}</strong>
        <button type="button" className="eye" onClick={toggleHidden} aria-label={hidden ? 'Tunjuk baki' : t('Sorok baki')}>
          <Icon name={hidden ? 'eyeOff' : 'eye'} size={18} />
        </button>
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
      </div>

      <div className="deck" onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd}>
        {visible.map((b, i) => {
          const pos = (i - index + count) % count
          const front = pos === 0
          const layer: CSSProperties = front
            ? { transform: `translateX(${drag}px) rotate(${drag / 40}deg)`, zIndex: count, transition: drag ? 'none' : undefined }
            : {
                transform: `translateX(${pos * 14}px) scale(${1 - pos * 0.06})`,
                zIndex: count - pos,
                opacity: pos > 2 ? 0 : 1,
                filter: `brightness(${1 - pos * 0.25})`,
                pointerEvents: 'none',
              }
          const c = accountColor(b)
          const m = perAccount.get(b.id) ?? { income: 0, spent: 0 }
          const meta = accountMeta(b.type)
          const [whole, cents] = Math.abs(b.balance).toFixed(2).split('.')
          return (
            <div
              key={b.id}
              className="acard"
              aria-hidden={!front}
              onClick={() => !front && setIndex(i)}
              style={{
                ...layer,
                background: `radial-gradient(120% 85% at 100% 100%, ${c}55 0%, ${c}14 38%, transparent 62%), linear-gradient(165deg, #202023 0%, #141416 55%, #0e0e10 100%)`,
              }}
            >
              <div className="acard__head">
                <span className="acard__logo" style={{ color: c }}>
                  {b.logo_url || autoLogo(b.name) ? (
                    <LogoTile src={b.logo_url || autoLogo(b.name)} name={b.name} color={c} size={44} />
                  ) : b.type === 'bank' ? (
                    <span className="acard__mono">{b.name.replace(/bank/i, '').trim().slice(0, 2).toUpperCase()}</span>
                  ) : (
                    <Icon name={meta.icon} size={20} />
                  )}
                </span>
                <span style={{ flex: 1 }}>
                  <span className="acard__name">{b.name}</span>
                  <span className="acard__type">
                    {TYPE_LABEL[b.type] ?? b.type}
                    {b.in_total !== false ? '' : ` · ${t('tak dikira dalam jumlah')}`}
                  </span>
                </span>
                {b.type === 'investment' ? (
                  <button
                    type="button"
                    className="acard__action"
                    onClick={() => open({ mode: 'new', kind: 'income', accountId: b.id, category: 'caruman_kwsp', note: t('Caruman KWSP') })}
                  >
                    {t('+ Caruman')}
                  </button>
                ) : null}
              </div>
              <div className={`acard__bal${b.balance < 0 ? ' neg' : ''}`}>
                <small>{b.balance < 0 ? '−RM' : 'RM'}</small>
                {hidden ? (
                  '••••'
                ) : (
                  <>
                    {Number(whole).toLocaleString('en-MY')}
                    <span className="cents">.{cents}</span>
                  </>
                )}
              </div>
              <div className="acard__foot">
                <div>
                  <span className="acard__label">{t('Masuk bulan ni')}</span>
                  <span className="acard__num">{fmt(round2(m.income))}</span>
                </div>
                <div>
                  <span className="acard__label">{t('Keluar bulan ni')}</span>
                  <span className="acard__num">{fmt(round2(m.spent))}</span>
                </div>
              </div>
            </div>
          )
        })}
      </div>

      <div className="dots">
        {visible.map((b, i) => (
          <button key={b.id} type="button" className={i === index ? 'on' : ''} onClick={() => setIndex(i)} aria-label={b.name} />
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
    </div>
  )
}
