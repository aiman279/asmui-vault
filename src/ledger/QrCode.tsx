// A saved receive-money QR drawn as a crisp code. Old saves (screenshots) are read once and upgraded.
import qrcode from 'qrcode-generator'
import { useEffect, useMemo, useState } from 'react'
import { decodeQrFrom, QR_TEXT } from './qr'

/** The QR as an SVG: black squares on white with the standard quiet zone. */
export function QrSvg({ text, className }: { text: string; className?: string }) {
  const { size, path } = useMemo(() => {
    const q = qrcode(0, 'M')
    q.addData(text)
    q.make()
    const n = q.getModuleCount()
    let d = ''
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + 4} ${r + 4}h1v1h-1z`
    return { size: n + 8, path: d }
  }, [text])
  return (
    <svg className={className} viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges" role="img" aria-label="QR">
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#111" />
    </svg>
  )
}

/** The QR's text for a saved value: direct for new saves, read from the picture for old ones. */
export function useQrText(saved: string | undefined, onRead?: (text: string) => void): string | null | undefined {
  const direct = saved?.startsWith(QR_TEXT) ? saved.slice(QR_TEXT.length) : null
  const [read, setRead] = useState<{ src: string; text: string | null } | null>(null)
  useEffect(() => {
    if (!saved || direct || read?.src === saved) return
    let alive = true
    void decodeQrFrom(saved).then((text) => {
      if (!alive) return
      setRead({ src: saved, text })
      if (text) onRead?.(text)
    })
    return () => {
      alive = false
    }
  }, [saved, direct, read?.src, onRead])
  if (!saved) return null
  if (direct) return direct
  return read?.src === saved ? read.text : undefined
}

/** Clean code when the QR can be read, the original picture otherwise. */
export function QrShow({ saved, alt, className, onRead }: { saved: string; alt: string; className?: string; onRead?: (text: string) => void }) {
  const text = useQrText(saved, onRead)
  if (text) return <QrSvg text={text} className={className} />
  if (saved.startsWith(QR_TEXT)) return null
  return <img src={saved} alt={alt} className={className} style={text === undefined ? { opacity: 0.4 } : undefined} />
}
