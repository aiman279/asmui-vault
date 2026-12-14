// POST /api/scan — reads a receipt photo with Claude (vision) and returns the fields for a new entry.
//
// Body:   { "image": "<base64 jpeg, no data: prefix>", "media_type": "image/jpeg" }
// Header: Authorization: Bearer <Supabase access token of the logged-in user>
// Env:    ANTHROPIC_API_KEY, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, optional SCAN_MODEL

const SUPABASE_URL = (process.env.SUPABASE_URL ?? '').replace(/\/$/, '')
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? ''
const ANTHROPIC_KEY = process.env.ANTHROPIC_API_KEY ?? ''
const MODEL = process.env.SCAN_MODEL || 'claude-haiku-5-5'

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })

const CATEGORIES = `food (makan & minum), groceries, transport [subs: fuel, toll, parking, maintenance, road_tax, insurance],
shopping, bills, rent, bnpl, subscription, health, entertainment, education, gift, travel, other`

const PROMPT = `You read Malaysian receipts (petrol stations, kedai makan, groceries, etc.).
Return ONLY one JSON object, no prose, with these keys:
{
  "is_receipt": boolean,
  "amount": number | null,        // grand total actually paid, in RM
  "merchant": string | null,      // short shop name + branch, e.g. "Petronas Jln Kebun"
  "date": "YYYY-MM-DD" | null,
  "time": "HH:MM" | null,         // 24h
  "category": string,             // one id from the list below
  "subcategory": string | null,   // e.g. "fuel" for petrol
  "fuel_type": string | null,     // e.g. "RON95", "RON97", "Diesel"
  "litres": number | null,
  "payment": "cash" | "card" | "ewallet" | null,
  "summary": string | null        // max 6 words, e.g. "RON95 20.12L" or "Nasi lemak + teh"
}
Category ids: ${CATEGORIES}
If something is unreadable use null. Never guess the amount.`

async function verifyUser(token: string): Promise<boolean> {
  if (!token) return false
  const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${token}` },
  })
  return res.ok
}

export function GET(): Response {
  return json({ ok: true, service: 'Sidecash scan', configured: Boolean(ANTHROPIC_KEY && SUPABASE_URL && SERVICE_KEY) })
}

export async function POST(request: Request): Promise<Response> {
  if (!ANTHROPIC_KEY) return json({ error: 'ANTHROPIC_API_KEY belum diset di Vercel' }, 500)

  const token = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!(await verifyUser(token))) return json({ error: 'unauthorized' }, 401)

  let body: { image?: string; media_type?: string }
  try {
    body = (await request.json()) as typeof body
  } catch {
    return json({ error: 'bad json' }, 400)
  }
  const image = (body.image ?? '').replace(/^data:[^,]+,/, '')
  if (!image || image.length > 6_000_000) return json({ error: 'gambar tiada / terlalu besar' }, 400)
  const mediaType = ['image/jpeg', 'image/png', 'image/webp'].includes(body.media_type ?? '') ? body.media_type : 'image/jpeg'

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': ANTHROPIC_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 600,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: mediaType, data: image } },
            { type: 'text', text: PROMPT },
          ],
        },
      ],
    }),
  })
  const data = (await res.json().catch(() => ({}))) as { content?: { type: string; text?: string }[]; error?: { message?: string } }
  if (!res.ok) return json({ error: data.error?.message ?? `AI ralat ${res.status}` }, 502)

  const text = (data.content ?? []).map((c) => c.text ?? '').join('')
  const match = text.match(/\{[\s\S]*\}/)
  if (!match) return json({ error: 'AI tak dapat baca resit' }, 422)
  try {
    return json({ ok: true, result: JSON.parse(match[0]) })
  } catch {
    return json({ error: 'AI tak dapat baca resit' }, 422)
  }
}
