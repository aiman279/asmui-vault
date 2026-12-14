// Emoji icons for categories (fallback: first letter).
const ICONS: Record<string, string> = {
  food: '🍜',
  groceries: '🛒',
  transport: '🚗',
  fuel: '⛽',
  toll: '🛣️',
  parking: '🅿️',
  maintenance: '🔧',
  road_tax: '📄',
  insurance: '🛡️',
  shopping: '🛍️',
  bills: '💡',
  rent: '🏠',
  bnpl: '💳',
  subscription: '🔁',
  health: '🩺',
  entertainment: '🎬',
  education: '📚',
  gift: '🤲',
  travel: '✈️',
  salary: '💼',
  bolt: '🟢',
  grab: '🚕',
  freelance: '💻',
  investment: '📈',
  dividend: '📈',
  returns: '📈',
  interest: '📈',
  caruman_kwsp: '🏦',
  other: '•',
}

export function catIcon(id: string | null | undefined): string {
  if (!id) return '•'
  return ICONS[id] ?? id.slice(0, 1).toUpperCase()
}

const ACCOUNT_ICONS: Record<string, string> = {
  bank: '🏦',
  ewallet: '📱',
  cash: '💵',
  credit: '💳',
}

export function accountIcon(type: string): string {
  return ACCOUNT_ICONS[type] ?? '🏦'
}
