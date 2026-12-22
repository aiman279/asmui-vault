// Line icons (24×24, stroke = currentColor). Hand-drawn in the style of SF Symbols / Lucide.
import type { CSSProperties } from 'react'

const P: Record<string, string> = {
  qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2.5v2.5H14zM17.5 17.5H20V20h-2.5zM14 19h2.5M19 14v2',
  utensils: 'M7 3v8M5 3v5a2 2 0 0 0 4 0V3M7 11v10M17 3c-1.7 0-3 2-3 5.5 0 2.3 1.2 3.5 3 3.5v9',
  cart: 'M3 4h2l2.3 10.5h10.4L20 7H6',
  car: 'M5 17h14M5 17v-5l2-5h10l2 5v5M5 17v2M19 17v2M3 12h18',
  fuel: 'M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M3 21h12M4 10h10M14 7l3 3v6.5a1.5 1.5 0 0 0 3 0V9l-3-3',
  road: 'M6 21 9 3M18 21 15 3M12 5v2M12 10.5v2.5M12 16.5v2.5',
  parking: 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM10 17V7h3a3 3 0 0 1 0 6h-3',
  wrench: 'M14.7 6.3a4 4 0 0 0-5.4 5.4L4 17l3 3 5.3-5.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z',
  file: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 13h6M9 17h6',
  shield: 'M12 3 5 6v6c0 4.5 3 7.5 7 9 4-1.5 7-4.5 7-9V6z',
  bag: 'M5.5 8h13l-1 13h-11zM9 8V6.5a3 3 0 0 1 6 0V8',
  bulb: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.7.5 1.1 1.3 1.1 2.2h5c0-.9.4-1.7 1.1-2.2A6 6 0 0 0 12 3z',
  home: 'M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z',
  card: 'M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM3 10h18M7 15h4',
  repeat: 'M17 2l3 3-3 3M4 11V9a4 4 0 0 1 4-4h12M7 22l-3-3 3-3M20 13v2a4 4 0 0 1-4 4H4',
  heart: 'M20.8 8.6A5 5 0 0 0 12 5.6a5 5 0 0 0-8.8 3c0 5.4 8.8 11.4 8.8 11.4s8.8-6 8.8-11.4z',
  play: 'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM10 9l5 3-5 3z',
  book: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5zM4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5',
  gift: 'M3 8h18v4H3zM5 12v9h14v-9M12 8v13M12 8C10 8 7.5 7 7.5 5.2 7.5 3.2 10.5 3.5 12 8zM12 8c2 0 4.5-1 4.5-2.8 0-2-3-1.7-4.5 2.8z',
  plane:
    'M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z',
  briefcase: 'M5 7h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2zM8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 13h18',
  zap: 'M13 2 4 14h7l-1 8 9-12h-7z',
  steering: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM12 14v7M10 12H3.5M14 12h6.5',
  laptop: 'M5 5h14v10H5zM2 19h20',
  trend: 'M3 17l6-6 4 4 8-8M15 7h6v6',
  landmark: 'M3 21h18M4 10h16M12 3 4 7v3h16V7zM6 10v8M10 10v8M14 10v8M18 10v8',
  dots: 'M6 12h.01M12 12h.01M18 12h.01',
  phone: 'M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM11 18h2',
  cash: 'M4 6h16a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM6 12h.01M18 12h.01',
  transfer: 'M7 7h13l-3-3M17 17H4l3 3',
  eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  eyeOff:
    'M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.2M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a10 10 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2',
  bell: 'M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10 21h4',
  sliders: 'M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6',
  link: 'M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1',
  check: 'M20 6 9 17l-5-5',
  skip: 'M5 4l10 8-10 8zM19 5v14',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  alert: 'M12 3 2 21h20zM12 10v4M12 17.5v.01',
  inbox: 'M4 13h4l1.5 2.5h5L16 13h4M5 5h14l1 8v6H4v-6z',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-4.3-4.3',
  chevron: 'M9 6l6 6-6 6',
  flag: 'M5 21V4M5 4h11l-2 4 2 4H5',
  target: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM12 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2z',
  piggy: 'M5 11a7 6 0 0 1 12-3l3-1v4l1 1v3h-2l-2 3h-3v-2H9v2H6l-1-3a5 5 0 0 1 0-4zM15 10h.01',
  users: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21c0-3.5 3-6 7-6s7 2.5 7 6M17 3.5a4 4 0 0 1 0 7.5M22 21c0-3-2-5-4.5-5.7',
  calendar: 'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM3 10h18M8 3v4M16 3v4',
  filter: 'M4 5h16l-6 8v5l-4 2v-7z',
  camera: 'M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1zM12 10a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z',
  receipt: 'M6 3h12v18l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5L6 21zM9 8h6M9 12h6M9 16h3',
  user: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5',
  logout: 'M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3',
}

export type IconName = keyof typeof P

export function Icon({ name, size = 20, style }: { name: IconName; size?: number; style?: CSSProperties }) {
  const extra =
    name === 'cart' ? (
      <>
        <circle cx="9" cy="19" r="1.4" fill="currentColor" stroke="none" />
        <circle cx="17" cy="19" r="1.4" fill="currentColor" stroke="none" />
      </>
    ) : name === 'car' ? (
      <>
        <circle cx="8" cy="14.5" r="1" fill="currentColor" stroke="none" />
        <circle cx="16" cy="14.5" r="1" fill="currentColor" stroke="none" />
      </>
    ) : null
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={name === 'dots' ? 3 : 1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={style}
    >
      <path d={P[name]} />
      {extra}
    </svg>
  )
}

/** Coloured rounded-square badge with an icon, e.g. for list rows. */
export function Badge({ name, tone, size = 38 }: { name: IconName; tone: string; size?: number }) {
  return (
    <span className="icon" style={{ width: size, height: size, background: `${tone}26`, color: tone }}>
      <Icon name={name} size={Math.round(size * 0.5)} />
    </span>
  )
}
