import { useEffect, type ReactNode } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { useEntry } from '../ledger/EntrySheet'
import { useLedger } from '../ledger/useLedger'
import { t } from '../ledger/i18n'
import { dayLabel, localParts } from '../ledger/time'
import { syncPushLang } from '../ledger/push'

export function Layout() {
  const { session, configured, reviewCount, offline, cachedAt, pendingCount, failedCount, refresh } = useLedger()
  const open = useEntry()
  const ready = configured && session
  // Pushes follow the app's language: tell the server once signed in (language changes reload the app).
  useEffect(() => {
    if (ready) void syncPushLang()
  }, [ready])

  return (
    <>
      <main className="app">
        {ready && (offline || pendingCount > 0) ? (
          <OfflineBar
            offline={offline}
            cachedAt={cachedAt}
            pending={pendingCount}
            failed={failedCount}
            onRetry={() => void refresh()}
          />
        ) : null}
        <Outlet />
      </main>
      {ready ? (
        <nav className="tabbar" aria-label={t('Menu utama')}>
          <div className="tabbar__inner">
            <Tab to="/" label="Home" icon={<HomeIcon />} end />
            <Tab to="/tx" label={t('Transaksi')} icon={<ListIcon />} />
            <button type="button" className="fab" aria-label={t('Tambah rekod')} onClick={() => open({ mode: 'new' })}>
              +
            </button>
            <Tab to="/goals" label={t('Matlamat')} icon={<FlagIcon />} />
            <Tab to="/more" label={t('Lagi')} icon={<MoreIcon />} badge={reviewCount} />
          </div>
        </nav>
      ) : null}
    </>
  )
}

function OfflineBar({
  offline,
  cachedAt,
  pending,
  failed,
  onRetry,
}: {
  offline: boolean
  cachedAt: number | null
  pending: number
  failed: number
  onRetry: () => void
}) {
  const parts: string[] = []
  if (offline) {
    parts.push('Offline')
    if (cachedAt) {
      const at = localParts(new Date(cachedAt).toISOString())
      parts.push(t('data setakat {when}', { when: `${dayLabel(at.date)} ${at.time}` }))
    }
  }
  const queued = pending - failed
  if (queued > 0) parts.push(t('{n} belum dihantar', { n: queued }))
  if (failed > 0) parts.push(t('{n} gagal dihantar, buka rekod untuk betulkan', { n: failed }))
  return (
    <div className={`banner ${failed > 0 ? 'banner--error' : 'banner--warn'} offline-bar`} role="status">
      <span>{parts.join(' · ')}</span>
      {!offline && pending > 0 ? (
        <button type="button" className="offline-bar__retry" onClick={onRetry}>
          {t('Hantar sekarang')}
        </button>
      ) : null}
    </div>
  )
}

function Tab({ to, label, icon, end, badge = 0 }: { to: string; label: string; icon: ReactNode; end?: boolean; badge?: number }) {
  return (
    <NavLink to={to} end={end} className={({ isActive }) => `tab${isActive ? ' active' : ''}`}>
      {icon}
      <span>{label}</span>
      {badge > 0 ? <span className="badge">{badge}</span> : null}
    </NavLink>
  )
}

const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' } as const

function HomeIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1v-9.5Z" {...stroke} />
    </svg>
  )
}

function FlagIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 21V4M5 4h11l-2 4 2 4H5" {...stroke} />
    </svg>
  )
}

function ListIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" {...stroke} />
    </svg>
  )
}


function MoreIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="6" cy="12" r="1.6" fill="currentColor" />
      <circle cx="12" cy="12" r="1.6" fill="currentColor" />
      <circle cx="18" cy="12" r="1.6" fill="currentColor" />
    </svg>
  )
}
