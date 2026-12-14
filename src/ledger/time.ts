import { t } from './i18n'
// All dates are shown in Malaysia time, whatever the phone's timezone.
const TZ = 'Asia/Kuala_Lumpur'

const partsFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

export function localParts(iso: string): { date: string; time: string } {
  const p = Object.fromEntries(partsFmt.formatToParts(new Date(iso)).map((x) => [x.type, x.value]))
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` }
}

export function toIso(date: string, time: string): string {
  return new Date(`${date}T${time || '12:00'}:00+08:00`).toISOString()
}

export function nowParts(): { date: string; time: string } {
  return localParts(new Date().toISOString())
}

export function monthKeyNow(): string {
  return nowParts().date.slice(0, 7)
}

export function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number)
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
  return { from: toIso(`${month}-01`, '00:00'), to: toIso(`${next}-01`, '00:00') }
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + delta, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

const MONTHS_MS = ['Jan', t('Feb'), t('Mac'), t('Apr'), t('Mei'), t('Jun'), t('Jul'), t('Ogo'), t('Sep'), t('Okt'), t('Nov'), t('Dis')]
const DAYS_MS = [t('Ahad'), t('Isnin'), t('Selasa'), t('Rabu'), t('Khamis'), t('Jumaat'), t('Sabtu')]

export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number)
  return `${MONTHS_MS[m - 1]} ${y}`
}

export function dayLabel(date: string): string {
  const today = nowParts().date
  const d = new Date(`${date}T00:00:00Z`)
  const yesterday = new Date(`${today}T00:00:00Z`)
  yesterday.setUTCDate(yesterday.getUTCDate() - 1)
  if (date === today) return t('Hari ini')
  if (date === yesterday.toISOString().slice(0, 10)) return t('Semalam')
  return `${DAYS_MS[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTHS_MS[d.getUTCMonth()]}`
}
