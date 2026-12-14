import { useEffect, useState } from 'react'
// Receipt scan: shrink the photo in the browser, send it to /api/scan, get fields back.
import { accessToken } from '../lib/sb'
import { t } from './i18n'

export interface ScanResult {
  is_receipt?: boolean
  amount: number | null
  merchant: string | null
  date: string | null
  time: string | null
  category: string
  subcategory: string | null
  fuel_type: string | null
  litres: number | null
  payment: 'cash' | 'card' | 'ewallet' | null
  summary: string | null
}

/** Resize a photo in the browser and return base64 JPEG (no data: prefix). */
export async function shrink(file: File, max = 1600, quality = 0.82): Promise<string> {
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('Gambar tak boleh dibuka'))
      el.src = url
    })
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(img.naturalWidth * scale)
    canvas.height = Math.round(img.naturalHeight * scale)
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', quality).split(',')[1]
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function scanReceipt(file: File): Promise<ScanResult> {
  const image = await shrink(file)
  const res = await fetch('/api/scan', {
    method: 'POST',
    headers: { Authorization: `Bearer ${await accessToken()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ image, media_type: 'image/jpeg' }),
  })
  const data = (await res.json().catch(() => ({}))) as { result?: ScanResult; error?: string }
  if (!res.ok || !data.result) throw new Error(data.error ?? `Ralat ${res.status}`)
  if (data.result.is_receipt === false) throw new Error(t('Ni bukan resit kot. Cuba ambil gambar lagi dekat.'))
  return data.result
}

// ── Is the AI key set on the server? (Scan & statement import need ANTHROPIC_API_KEY, a paid API.) ──

let aiCache: boolean | null = null
let aiPromise: Promise<boolean> | null = null

function checkAi(): Promise<boolean> {
  aiPromise ??= fetch('/api/scan')
    .then((r) => r.json())
    .then((d: { configured?: boolean }) => (aiCache = Boolean(d.configured)))
    .catch(() => (aiCache = false))
  return aiPromise
}

/** true when AI features can run; false (hidden) until the server says so. */
export function useAiAvailable(): boolean {
  const [ok, setOk] = useState(aiCache ?? false)
  useEffect(() => {
    if (aiCache === null) void checkAi().then(setOk)
  }, [])
  return ok
}
