import type { CSSProperties, ReactNode } from 'react'
import { autoLogo, LogoTile } from './BankPicker'
import { Icon } from './icons'
import { accountMeta } from './meta'
import { t } from './i18n'
import type { AccountBalance } from './types'

// Solid wallet-style card colours (two stops each) per bank / account type.
function fill(b: Pick<AccountBalance, 'name' | 'type'>): [string, string] {
  const n = b.name.toLowerCase()
  if (n.includes('maybank') || n.includes('mae')) return ['#ffd25e', '#f5a524']
  if (n.includes('cimb')) return ['#ff7b72', '#e5383b']
  if (n.includes('aeon')) return ['#cf8bff', '#9b4dde']
  if (n.includes('tng') || n.includes('touch')) return ['#6be6f2', '#23c2d6']
  if (n.includes('kwsp') || n.includes('epf')) return ['#3fd99a', '#0e9f6e']
  if (n.includes('asnb') || n.includes('asb')) return ['#9d9cff', '#5b5bd6']
  if (n.includes('bsn')) return ['#5fd3c4', '#2a9d8f']
  if (n.includes('rhb')) return ['#6f9bff', '#2f5fe0']
  if (n.includes('public')) return ['#ff6b7a', '#c1121f']
  switch (b.type) {
    case 'cash':
      return ['#ffb066', '#f47c20']
    case 'ewallet':
      return ['#6be6f2', '#23c2d6']
    case 'credit':
      return ['#454b6e', '#23263a']
    case 'investment':
      return ['#9d9cff', '#5b5bd6']
    default:
      return ['#78b0ff', '#3b7bf0']
  }
}

/** Dark text on light cards (yellow, cyan), white text on dark ones. */
function ink(hex: string): string {
  const v = parseInt(hex.slice(1), 16)
  const [r, g, b] = [(v >> 16) & 255, (v >> 8) & 255, v & 255].map((c) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.36 ? '#141416' : '#ffffff'
}

/** The first colour of an account's card (for small accents such as the Home mini stack). */
export function cardColor(b: Pick<AccountBalance, 'name' | 'type'>): string {
  return fill(b)[1]
}

/** Card gradient stops and the text colour that reads on them. */
export function cardStyle(b: Pick<AccountBalance, 'name' | 'type'>): { c1: string; c2: string; ink: string } {
  const [c1, c2] = fill(b)
  return { c1, c2, ink: ink(c1) }
}

const TYPE_LABEL: Record<string, string> = {
  bank: 'Bank',
  ewallet: 'E-wallet',
  cash: t('Tunai'),
  credit: t('Kad kredit'),
  investment: t('Simpanan'),
}

export function WalletCard({
  account: b,
  hidden = false,
  big = false,
  extra,
  foot,
  onBalance,
  onClick,
  className = '',
  style,
  ariaHidden,
  ref,
}: {
  account: Pick<AccountBalance, 'id' | 'name' | 'type' | 'balance' | 'in_total' | 'logo_url'>
  hidden?: boolean
  big?: boolean
  extra?: ReactNode
  foot?: ReactNode
  onBalance?: (e: React.MouseEvent) => void
  onClick?: () => void
  className?: string
  style?: CSSProperties
  ariaHidden?: boolean
  ref?: React.Ref<HTMLDivElement>
}) {
  const [c1, c2] = fill(b)
  const color = ink(c2)
  const logo = b.logo_url || autoLogo(b.name)
  const owed = b.type === 'credit' || b.balance < 0
  const [whole, cents] = Math.abs(b.balance).toFixed(2).split('.')
  return (
    <div
      ref={ref}
      className={`wcard${big ? ' wcard--big' : ''}${color === '#ffffff' ? ' wcard--light-ink' : ''} ${className}`}
      aria-hidden={ariaHidden}
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      style={{ ...style, ['--c1' as string]: c1, ['--c2' as string]: c2, color }}
    >
      <div className="wcard__head">
        <span className="wcard__logo">
          {logo ? <LogoTile src={logo} name={b.name} color={c2} size={big ? 36 : 30} /> : <Icon name={accountMeta(b.type).icon} size={big ? 19 : 16} />}
        </span>
        <span className="wcard__titles">
          <span className="wcard__name">{b.name}</span>
          <span className="wcard__type">
            {TYPE_LABEL[b.type] ?? b.type}
            {b.in_total !== false ? '' : ` · ${t('tak dikira')}`}
          </span>
        </span>
        {extra}
      </div>
      <div className="wcard__bottom">
        <div className="wcard__amount" onClick={onBalance}>
          <span className="wcard__label">{owed && b.balance < 0 ? t('Hutang') : t('Baki')}</span>
          <span className="wcard__bal">
            <small>{b.balance < 0 ? '−RM' : 'RM'}</small>
            {hidden ? (
              '••••'
            ) : (
              <>
                {Number(whole).toLocaleString('en-MY')}
                <span className="wcard__cents">.{cents}</span>
              </>
            )}
          </span>
        </div>
        {foot}
      </div>
    </div>
  )
}
