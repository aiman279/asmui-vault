// "Receive money" QR images per account (DuitNow QR), kept in their own table so the account list stays light.
import { useCallback, useEffect, useState } from 'react'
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

/** Shrink a QR screenshot from the photo album to at most 640 px on its long side (JPEG on white). */
export async function qrFromFile(file: File): Promise<string> {
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('image'))
      el.src = url
    })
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
