// "Receive money" QR images per account (DuitNow QR), kept in their own table so the account list stays light.
import { useCallback, useEffect, useState } from 'react'
import jsQR from 'jsqr'
import { rest } from '../lib/sb'

const missing = (e: unknown) => /relation|does not exist|schema cache|Could not find the table/i.test(e instanceof Error ? e.message : String(e))

/** Which accounts have a QR (ids only: cheap enough for Home). */
export function useQrIds() {
  const [ids, setIds] = useState<Set<string>>(new Set())
  const [unavailable, setUnavailable] = useState(false)
  const load = useCallback(async () => {
    try {
      const rows = await rest<{ account_id: string }[]>('account_qr?select=account_id')
      setIds(new Set(rows.map((r) => r.account_id)))
      setUnavailable(false)
    } catch (e) {
      if (missing(e)) setUnavailable(true)
    }
  }, [])
  useEffect(() => {
    void load()
  }, [load])
  return { ids, unavailable, reload: load }
}

/** The QR images themselves (loaded when the QR screen opens; kept on the phone for offline use). */
export function useQrImages(enabled: boolean) {
  const [images, setImages] = useState<Map<string, string>>(new Map())
  const [loading, setLoading] = useState(enabled)
  useEffect(() => {
    if (!enabled) return
    let alive = true
    setLoading(true)
    rest<{ account_id: string; image: string }[]>('account_qr?select=account_id,image')
      .then((rows) => alive && setImages(new Map(rows.map((r) => [r.account_id, r.image]))))
      .catch(() => {})
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [enabled])
  return { images, loading }
}

export async function saveQr(accountId: string, image: string): Promise<void> {
  await rest('account_qr?on_conflict=account_id', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ account_id: accountId, image, updated_at: new Date().toISOString() }),
  })
}

export async function deleteQr(accountId: string): Promise<void> {
  await rest(`account_qr?account_id=eq.${accountId}`, { method: 'DELETE' })
}

/** Saved value that holds the QR's own text (redrawn crisp) instead of a picture of it. */
export const QR_TEXT = 'qr:'

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const el = new Image()
    el.onload = () => resolve(el)
    el.onerror = () => reject(new Error('image'))
    el.src = src
  })
}

/** Read the QR code inside a picture (a whole bank-app screenshot is fine). Null when none is found. */
export function decodeQr(img: HTMLImageElement): string | null {
  const long = Math.max(img.naturalWidth, img.naturalHeight)
  // Small saved copies are scaled up (more pixels per square helps the reader); coloured codes
  // (red, blue, yellow backgrounds) are also tried with each pixel's darkest / lightest channel.
  for (const side of [1200, 1800, 800]) {
    const scale = side / long
    if (scale > 3) continue
    const w = Math.max(1, Math.round(img.naturalWidth * scale))
    const h = Math.max(1, Math.round(img.naturalHeight * scale))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return null
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, w, h)
    ctx.imageSmoothingEnabled = scale < 1
    ctx.drawImage(img, 0, 0, w, h)
    const raw = ctx.getImageData(0, 0, w, h).data
    for (const mode of ['raw', 'min', 'max'] as const) {
      const px = mode === 'raw' ? raw : channel(raw, mode)
      const found = jsQR(px, w, h, { inversionAttempts: 'attemptBoth' })
      if (found?.data) return found.data
    }
  }
  return null
}

function channel(src: Uint8ClampedArray, mode: 'min' | 'max'): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length)
  for (let i = 0; i < src.length; i += 4) {
    const v = mode === 'min' ? Math.min(src[i], src[i + 1], src[i + 2]) : Math.max(src[i], src[i + 1], src[i + 2])
    out[i] = out[i + 1] = out[i + 2] = v
    out[i + 3] = 255
  }
  return out
}

/** Decode a saved picture (old QRs were stored as screenshots). */
export async function decodeQrFrom(src: string): Promise<string | null> {
  try {
    return decodeQr(await loadImage(src))
  } catch {
    return null
  }
}

/**
 * From a QR screenshot in the photo album: keep the QR's text when it can be read (shown as a clean code),
 * otherwise a picture shrunk to at most 640 px on its long side (JPEG on white).
 */
export async function qrFromFile(file: File): Promise<string> {
  const url = URL.createObjectURL(file)
  try {
    const img = await loadImage(url)
    const text = decodeQr(img)
    if (text) return QR_TEXT + text
    const scale = Math.min(1, 640 / Math.max(img.naturalWidth, img.naturalHeight))
    const w = Math.round(img.naturalWidth * scale)
    const h = Math.round(img.naturalHeight * scale)
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, w, h)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, 0, 0, w, h)
    return canvas.toDataURL('image/jpeg', 0.9)
  } finally {
    URL.revokeObjectURL(url)
  }
}
