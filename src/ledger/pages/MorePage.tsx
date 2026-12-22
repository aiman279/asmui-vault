import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { getSession, signOut, updateNickname } from '../../lib/sb'
import { Badge, type IconName } from '../icons'
import { lockSupported, useLock } from '../lock'
import { currentSubscription, disablePush, enablePush, pushSupported } from '../push'
import { exportCsv } from '../export'
import { useAiAvailable } from '../scan'
import { LedgerGate, Top } from '../ui'
import { useLedger } from '../useLedger'
import { lang, setLang, t } from '../i18n'

export function MorePage() {
  return (
    <LedgerGate>
      <MoreInner />
    </LedgerGate>
  )
}

function MoreInner() {
  const { reviewCount, accounts, rules } = useLedger()
  const ai = useAiAvailable()
  const items = [
    { to: '/akaun', icon: 'landmark' as IconName, tone: '#4f9dff', title: t('Akaun'), meta: t('{n} akaun · baki & notification app', { n: accounts.filter((a) => !a.archived).length }) },
    { to: '/baki', icon: 'check' as IconName, tone: '#32d74b', title: t('Semak baki'), meta: t('Banding baki Sidecash dengan app bank') },
    { to: '/semak', icon: 'bell' as IconName, tone: '#ffb340', title: t('Semak notification'), meta: t('Yang tak pasti & log terkini'), badge: reviewCount },
    ...(ai ? [{ to: '/import', icon: 'file' as IconName, tone: '#64d2ff', title: t('Import penyata'), meta: t('PDF / gambar / CSV bank, AI cari yang terlepas') }] : []),
    { to: '/insights', icon: 'trend' as IconName, tone: '#bf5af2', title: t('Laporan'), meta: t('Trend bulanan & net worth') },
    { to: '/driver', icon: 'steering' as IconName, tone: '#ff9f0a', title: 'Driver', meta: t('Pendapatan Grab & Bolt, minyak, tol') },
    { to: '/travel', icon: 'plane' as IconName, tone: '#5ac8fa', title: t('Travel'), meta: t('Trip, bajet & mata wang asing') },
    { to: '/peraturan', icon: 'sliders' as IconName, tone: '#7d7aff', title: t('Peraturan auto'), meta: t('{n} peraturan kategori', { n: rules.length }) },
    { to: '/setup', icon: 'link' as IconName, tone: '#32d74b', title: t('Setup Shortcut'), meta: t('Sambung notification bank & Apple Pay') },
  ]

  return (
    <div className="stack">
      <Top title={t('Lagi')} />
      <div className="card card--flush">
        <div className="list">
          {items.map((i) => (
            <Link key={i.to} to={i.to} className="row">
              <Badge name={i.icon} tone={i.tone} />
              <span className="row__main">
                <span className="row__title" style={{ display: 'block' }}>
                  {i.title}
                  {i.badge ? <span className="badge badge--inline">{i.badge}</span> : null}
                </span>
                <span className="row__meta" style={{ display: 'block' }}>
                  {i.meta}
                </span>
              </span>
              <span className="row__chev">›</span>
            </Link>
          ))}
        </div>
      </div>

      <NicknameRow />

      <div className="card card--flush">
        <div className="row">
          <Badge name="file" tone="#64d2ff" />
          <span className="row__main">
            <span className="row__title" style={{ display: 'block' }}>
              {t('Bahasa')}
            </span>
          </span>
          <div className="seg" style={{ width: 120 }}>
            <button type="button" className={lang === 'ms' ? 'on' : ''} onClick={() => lang !== 'ms' && setLang('ms')}>
              BM
            </button>
            <button type="button" className={lang === 'en' ? 'on' : ''} onClick={() => lang !== 'en' && setLang('en')}>
              EN
            </button>
          </div>
        </div>
      </div>

      <FaceIdRow />
      <PushRow />

      <div className="card card--flush">
        <ExportRow />
      </div>

      <div className="card">
        <p className="small muted">{t('Log masuk sebagai')}</p>
        <p style={{ marginTop: 4 }}>{getSession()?.user.email ?? '—'}</p>
        <button type="button" className="btn btn--block" style={{ marginTop: 12 }} onClick={() => signOut()}>
          {t('Log keluar')}
        </button>
      </div>

      <p className="faint small" style={{ textAlign: 'center' }}>
        Sidecash v2.0
      </p>
    </div>
  )
}

function NicknameRow() {
  const saved = getSession()?.user.nickname ?? ''
  const [value, setValue] = useState(saved)
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')

  async function save() {
    if (value.trim() === saved.trim()) return
    setState('saving')
    try {
      await updateNickname(value)
      setState('saved')
    } catch {
      setState('error')
    }
  }

  return (
    <div className="card card--flush">
      <div className="row">
        <Badge name="user" tone="#ff9f0a" />
        <span className="row__main">
          <span className="row__title" style={{ display: 'block' }}>
            {t('Nickname')}
          </span>
          <span className="row__meta" style={{ display: 'block' }}>
            {state === 'saving' ? t('Menyimpan…') : state === 'saved' ? t('Disimpan') : state === 'error' ? t('Tak berjaya simpan') : t('Nama untuk "Hi" di Home')}
          </span>
        </span>
        <input
          className="nick-input"
          value={value}
          maxLength={20}
          placeholder={t('Contoh: Aiman')}
          onChange={(e) => {
            setValue(e.target.value)
            setState('idle')
          }}
          onBlur={() => void save()}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        />
      </div>
    </div>
  )
}

function PushRow() {
  const [on, setOn] = useState<boolean | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    void currentSubscription()
      .then((s) => setOn(Boolean(s)))
      .catch(() => setOn(false))
  }, [])

  async function toggle() {
    setBusy(true)
    setMsg(null)
    try {
      if (on) {
        await disablePush()
        setOn(false)
      } else {
        await enablePush()
        setOn(true)
        setMsg(t('Peringatan dihidupkan. Kau akan dapat notification pukul 9 pagi bila ada bil due dalam 3 hari.'))
      }
    } catch (e) {
      const code = (e as Error).message
      setMsg(
        code === 'denied'
          ? t('Notification ditolak. Benarkan dalam Settings → Notifications → Sidecash.')
          : code === 'not-configured'
            ? t('VAPID key belum diset dalam Vercel.')
            : code === 'unsupported'
              ? t('Buka Sidecash dari icon Home Screen untuk guna notification.')
              : code,
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="card card--flush">
      <div className="row">
        <Badge name="bell" tone="#ff453a" />
        <span className="row__main">
          <span className="row__title" style={{ display: 'block' }}>
            {t('Peringatan bil')}
          </span>
          <span className="row__meta" style={{ display: 'block' }}>
            {msg ?? (pushSupported() ? t('Notification untuk bil & ansuran yang due') : t('Buka Sidecash dari icon Home Screen untuk guna notification.'))}
          </span>
        </span>
        <button type="button" className={`toggle${on ? ' on' : ''}`} disabled={busy || on === null} onClick={() => void toggle()} aria-label={t('Peringatan bil')} />
      </div>
    </div>
  )
}

function ExportRow() {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  return (
    <button
      type="button"
      className="row"
      disabled={busy}
      onClick={() => {
        setBusy(true)
        setMsg(null)
        void exportCsv()
          .then((n) => setMsg(t('{n} rekod dieksport', { n })))
          .catch((e: Error) => setMsg(e.message))
          .finally(() => setBusy(false))
      }}
    >
      <Badge name="file" tone="#30d158" />
      <span className="row__main">
        <span className="row__title" style={{ display: 'block' }}>
          {t('Export CSV')}
        </span>
        <span className="row__meta" style={{ display: 'block' }}>
          {busy ? '…' : (msg ?? t('Semua rekod & transfer, untuk backup atau Excel'))}
        </span>
      </span>
      <span className="row__chev">›</span>
    </button>
  )
}

function FaceIdRow() {
  const { enabled, enable, disable } = useLock()
  const [supported, setSupported] = useState<boolean | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  useEffect(() => {
    void lockSupported().then(setSupported)
  }, [])

  async function toggle() {
    setMsg(null)
    if (enabled) return disable()
    try {
      await enable()
      setMsg(t('Face ID dihidupkan. App akan minta Face ID bila dibuka.'))
    } catch (e) {
      setMsg(e instanceof Error ? e.message : t('Tak berjaya hidupkan Face ID'))
    }
  }

  return (
    <div className="card card--flush">
      <div className="row">
        <Badge name="shield" tone="#32d74b" />
        <span className="row__main">
          <span className="row__title" style={{ display: 'block' }}>
            {t('Kunci dengan Face ID')}
          </span>
          <span className="row__meta" style={{ display: 'block' }}>
            {supported === false ? 'Tak disokong dalam browser ni' : t('Minta Face ID setiap kali buka app')}
          </span>
        </span>
        <button
          type="button"
          className={`toggle${enabled ? ' on' : ''}`}
          aria-label={t('Kunci dengan Face ID')}
          disabled={supported === false}
          onClick={() => void toggle()}
        />
      </div>
      {msg ? (
        <p className="small muted" style={{ padding: '0 16px 12px' }}>
          {msg}
        </p>
      ) : null}
    </div>
  )
}
