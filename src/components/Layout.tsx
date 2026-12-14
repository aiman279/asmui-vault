import type { ReactNode } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { useEntry } from '../ledger/EntrySheet'
import { useLedger } from '../ledger/useLedger'
import { t } from '../ledger/i18n'

export function Layout() {
  const { session, configured, reviewCount } = useLedger()
  const open = useEntry()
  const ready = configured && session

  return (
    <>
      <main className="app">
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
            <Tab to="/driver" label="Driver" icon={<CarIcon />} />
            <Tab to="/more" label={t('Lagi')} icon={<MoreIcon />} badge={reviewCount} />
          </div>
        </nav>
      ) : null}
    </>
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

function ListIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" {...stroke} />
    </svg>
  )
}

function CarIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 16V11l2-5h10l2 5v5M5 16h14M5 16v2M19 16v2M3 11h18" {...stroke} />
      <circle cx="8" cy="13.5" r="1" fill="currentColor" />
      <circle cx="16" cy="13.5" r="1" fill="currentColor" />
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
