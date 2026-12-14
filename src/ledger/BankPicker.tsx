import { useState } from 'react'
import { Icon } from './icons'
import { t } from './i18n'

// Logo files are supplied by the user in public/logos/<slug>.png (see public/logos/README.txt).
export const BANKS: { slug: string; name: string; color: string }[] = [
  { slug: 'cimb', name: 'CIMB', color: '#d2232a' },
  { slug: 'maybank', name: 'Maybank', color: '#f2b705' },
  { slug: 'aeon', name: 'AEON Bank', color: '#b5179e' },
  { slug: 'tng', name: 'TNG eWallet', color: '#1f6feb' },
  { slug: 'kwsp', name: 'KWSP', color: '#0f9d58' },
  { slug: 'rezeki', name: 'Rezeki', color: '#ffffff' },
  { slug: 'asb', name: 'ASB', color: '#e0a100' },
  { slug: 'bank-islam', name: 'Bank Islam', color: '#c2185b' },
  { slug: 'bsn', name: 'BSN', color: '#2a9d8f' },
  { slug: 'rhb', name: 'RHB', color: '#1d4ed8' },
  { slug: 'public-bank', name: 'Public Bank', color: '#c1121f' },
  { slug: 'hong-leong', name: 'Hong Leong', color: '#003a70' },
  { slug: 'ambank', name: 'AmBank', color: '#e30613' },
  { slug: 'bank-rakyat', name: 'Bank Rakyat', color: '#0066b3' },
  { slug: 'gxbank', name: 'GXBank', color: '#6c3cff' },
  { slug: 'ryt', name: 'Ryt Bank', color: '#2b2bff' },
  { slug: 'boost', name: 'Boost', color: '#ee2e24' },
  { slug: 'grabpay', name: 'GrabPay', color: '#00b14f' },
  { slug: 'shopeepay', name: 'ShopeePay', color: '#ee4d2d' },
]

/** "Automatik": pick a logo from the account name (e.g. "AEON Bank" → /logos/aeon.png). */
export function autoLogo(name: string): string | null {
  const n = name.toLowerCase()
  const hit = BANKS.find((b) => {
    if (b.slug === 'maybank') return n.includes('maybank') || n.includes('mae')
    if (b.slug === 'tng') return n.includes('tng') || n.includes('touch')
    if (b.slug === 'kwsp') return n.includes('kwsp') || n.includes('epf')
    return n.includes(b.slug.replace('-', ' ')) || n.includes(b.slug)
  })
  return hit ? logoPath(hit.slug) : null
}

export function logoPath(slug: string): string {
  return `/logos/${slug}.png`
}

/** Square logo tile; falls back to initials in the brand colour when the file is missing. */
export function LogoTile({ src, name, color, size = 44 }: { src?: string | null; name: string; color: string; size?: number }) {
  const [broken, setBroken] = useState(false)
  if (src && !broken) {
    return (
      <img
        src={src}
        alt=""
        onError={() => setBroken(true)}
        style={{ width: size, height: size, borderRadius: size * 0.25, objectFit: 'cover', display: 'block' }}
      />
    )
  }
  const initials = name.replace(/bank/i, '').trim().slice(0, 2).toUpperCase() || name.slice(0, 2).toUpperCase()
  return (
    <span
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.25,
        display: 'grid',
        placeItems: 'center',
        background: 'linear-gradient(160deg, #2c2c30, #1a1a1d)',
        border: '1px solid rgba(255,255,255,0.08)',
        color,
        fontWeight: 700,
        fontSize: size * 0.3,
      }}
    >
      {initials}
    </span>
  )
}

/** Square-crop a photo/screenshot of a logo to 256×256 (centre), as a small data URL saved on the account. */
async function logoFromFile(file: File): Promise<string> {
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('image'))
      el.src = url
    })
    const side = Math.min(img.naturalWidth, img.naturalHeight)
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 256
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, 256, 256)
    ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, 256, 256)
    return canvas.toDataURL('image/jpeg', 0.88)
  } finally {
    URL.revokeObjectURL(url)
  }
}

export function BankPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const uploaded = value.startsWith('data:')
  return (
    <div>
      <div className="logo-row">
        <label className={`logo-opt logo-opt--upload${uploaded ? ' on' : ''}`} title={t('Upload logo')}>
          {uploaded ? <LogoTile src={value} name="" color="#fff" size={46} /> : <Icon name="camera" size={20} />}
          <input
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) void logoFromFile(file).then(onChange).catch(() => {})
            }}
          />
        </label>
        <button type="button" className={`logo-opt logo-opt--auto${!value ? ' on' : ''}`} onClick={() => onChange('')}>
          {t('Automatik')}
        </button>
        {BANKS.map((b) => {
          const path = logoPath(b.slug)
          return (
            <button
              key={b.slug}
              type="button"
              className={`logo-opt${value === path ? ' on' : ''}`}
              onClick={() => onChange(path)}
              aria-label={b.name}
              title={b.name}
            >
              <LogoTile src={path} name={b.name} color={b.color} size={46} />
            </button>
          )
        })}
      </div>
      <p className="faint small" style={{ marginTop: 8 }}>
        {t('Tekan ikon kamera untuk upload logo sendiri (screenshot atau gambar). Ia dipotong segi empat dan disimpan dengan akaun ni.')}
      </p>
    </div>
  )
}
