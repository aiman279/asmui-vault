// Push text in the language the user picked in the app (saved per device on push_subscriptions.lang).
export type Lang = 'ms' | 'en'

export const asLang = (v: unknown): Lang => (v === 'ms' ? 'ms' : 'en')

// Notes Sidecash writes itself are stored in BM; English versions for pushes (same rules as the app).
const NOTE_EN: [RegExp, string][] = [
  [/^Reload kad TNG \(tol\)$/, 'TNG card reload (toll)'],
  [/^Bayaran tol$/, 'Toll payment'],
  [/^Auto: tambah duit sebelum bayar$/, 'Auto: top-up before paying'],
  [/^Auto: tambah duit ke (.+) sebelum bayar$/, 'Auto: top-up to $1 before paying'],
  [/^Auto: transfer antara akaun sendiri$/, 'Auto: transfer between own accounts'],
  [/^Auto: ke (.+) \(tiada notification duit masuk\)$/, 'Auto: to $1 (no money-in alert)'],
  [/^Auto: ke (.+)$/, 'Auto: to $1'],
  [/^Pelarasan baki$/, 'Balance adjustment'],
]

export function noteIn(lang: Lang, note: string): string {
  if (lang !== 'en' || !note) return note
  for (const [re, en] of NOTE_EN) if (re.test(note)) return note.replace(re, en)
  return note
}

const CAT_EN: Record<string, string> = {
  food: 'Food & Dining', groceries: 'Groceries', transport: 'Transport', fuel: 'Fuel', toll: 'Toll', parking: 'Parking',
  maintenance: 'Car service', road_tax: 'Road tax', insurance: 'Insurance', shopping: 'Shopping', bills: 'Bills & Utilities',
  rent: 'Rent', bnpl: 'Loans & BNPL', subscription: 'Subscriptions', health: 'Health', entertainment: 'Entertainment',
  education: 'Education', gift: 'Charity & Gifts', travel: 'Travel', salary: 'Salary', bolt: 'Bolt', grab: 'Grab',
  freelance: 'Freelance', investment: 'Investment', dividend: 'Dividend', returns: 'Returns', interest: 'Interest / Profit',
  caruman_kwsp: 'EPF contribution', other: 'Other',
}

export function catIn(lang: Lang, id: string, name: string | undefined): string {
  return lang === 'en' ? (CAT_EN[id] ?? name ?? id) : (name ?? id)
}
