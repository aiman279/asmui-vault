// Full-screen QR to show a payer: one page per account, swipe left/right (native scroll snap).
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { t } from './i18n'
import { QR_TEXT, saveQr, useQrImages } from './qr'
import { QrShow } from './QrCode'
import type { Account } from './types'
import { autoLogo, LogoTile } from './BankPicker'
import { Icon } from './icons'
import { accountMeta } from './meta'
import { cardStyle } from './WalletCard'

export function QrViewer({ accounts, startId, onClose }: { accounts: Account[]; startId?: string; onClose: () => void }) {
  const { images, loading } = useQrImages(true)
  const list = accounts.filter((a) => images.has(a.id))
  const [index, setIndex] = useState(0)
  const track = useRef<HTMLDivElement>(null)
  const jumped = useRef(false)

  // Open on the account that was tapped.
  useEffect(() => {
    if (jumped.current || !list.length || !track.current) return
    const i = Math.max(0, list.findIndex((a) => a.id === startId))
    track.current.scrollTo({ left: i * track.current.clientWidth, behavior: 'instant' as ScrollBehavior })
    setIndex(i)
    jumped.current = true
  }, [list, startId])

  // Close with the back gesture / Escape.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return createPortal(
    <div className="qrv" role="dialog" aria-label="QR">
      <div className="qrv__top">
        <span className="qrv__title">{list[index]?.name ?? 'QR'}</span>
        <button type="button" className="qrv__close" onClick={onClose} aria-label={t('Tutup')}>
          ✕
        </button>
      </div>
      {loading && !list.length ? <p className="qrv__msg">{t('Memuatkan QR…')}</p> : null}
      {!loading && !list.length ? <p className="qrv__msg">{t('Belum ada QR. Tambah dalam Akaun → pilih akaun → QR terima duit.')}</p> : null}
      <div
        ref={track}
        className="qrv__track"
        onScroll={(e) => {
          const el = e.currentTarget
          setIndex(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)))
        }}
      >
        {list.map((a) => {
          // No balance here: this screen is shown to the person paying.
          const c = cardStyle(a)
          const logo = a.logo_url || autoLogo(a.name)
          return (
            <div key={a.id} className="qrv__page">
              <div className="qrv__paper">
                <QrShow
                  saved={images.get(a.id)!}
                  alt={`QR ${a.name}`}
                  className="qrv__code"
                  onRead={(text) => void saveQr(a.id, QR_TEXT + text).catch(() => {})}
                />
                <span className="qrv__cap">DuitNow QR</span>
              </div>
              <div className="qrv__acc" style={{ background: `linear-gradient(135deg, ${c.c1}, ${c.c2})`, color: c.ink }}>
                <span className="qrv__acc-logo">
                  {logo ? <LogoTile src={logo} name={a.name} color={c.c2} size={34} /> : <Icon name={accountMeta(a.type).icon} size={18} />}
                </span>
                <span className="qrv__acc-text">
                  <b>{a.name}</b>
                  <small>{t('DuitNow QR · terima duit')}</small>
                </span>
              </div>
            </div>
          )
        })}
      </div>
      {list.length > 1 ? (
        <div className="qrv__dots">
          {list.map((a, i) => (
            <button
              key={a.id}
              type="button"
              className={i === index ? 'on' : ''}
              aria-label={a.name}
              onClick={() => track.current?.scrollTo({ left: i * track.current.clientWidth, behavior: 'smooth' })}
            />
          ))}
        </div>
      ) : null}
      <p className="qrv__hint">{t('Naikkan kecerahan skrin kalau susah nak scan.')}</p>
    </div>,
    document.body,
  )
}
