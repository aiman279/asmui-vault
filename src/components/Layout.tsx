import { NavLink, Outlet } from 'react-router-dom'
import { LanguageToggle } from './LanguageToggle'
import { ThemeToggle } from './ThemeToggle'
import { useLanguage } from '../hooks/useLanguage'
import { useLedger } from '../ledger/useLedger'

export function Layout() {
  const { t } = useLanguage()
  const { reviewCount } = useLedger()

  const links = [
    { to: '/', label: 'Akaun', icon: WealthIcon, badge: 0 },
    { to: '/tx', label: 'Transaksi', icon: SpendIcon, badge: 0 },
    { to: '/driver', label: 'Driver', icon: GrabIcon, badge: 0 },
    { to: '/semak', label: 'Semak', icon: InboxIcon, badge: reviewCount },
    { to: '/more', label: t('nav.more'), icon: MoreIcon, badge: 0 },
  ]

  return (
    <div className="app-shell">
      <div className="app-bg" aria-hidden="true" />
      <header className="topbar">
        <div className="topbar__inner">
          <div className="brand">
            <span className="brand__mark" aria-hidden="true" />
            <div>
              <p className="brand__name">Sidecash</p>
              <p className="brand__tag">{t('brand.tag')}</p>
            </div>
          </div>
          <div className="topbar__actions">
            <LanguageToggle />
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="page">
        <Outlet />
      </main>

      <nav className="bottom-nav" aria-label="Main">
        {links.map(({ to, label, icon: Icon, badge }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            className={({ isActive }) =>
              `bottom-nav__link${isActive ? ' is-active' : ''}`
            }
          >
            <Icon />
            <span>{label}</span>
            {badge > 0 ? <span className="bottom-nav__badge">{badge}</span> : null}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}

function GrabIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path
        d="M8 13.5c1.2 1.4 2.5 2.1 4 2.1s2.8-.7 4-2.1"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <circle cx="9.2" cy="10.2" r="1" fill="currentColor" />
      <circle cx="14.8" cy="10.2" r="1" fill="currentColor" />
    </svg>
  )
}

function SpendIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M12 20V8m0 0 4 4m-4-4-4 4M5 4h14"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function WealthIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M4 19V9l8-5 8 5v10"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path
        d="M9 19v-5h6v5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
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

function InboxIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M4 13h4l1.5 2.5h5L16 13h4M5 5h14l1 8v6H4v-6l1-8Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
    </svg>
  )
}
