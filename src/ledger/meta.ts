import type { IconName } from './icons'

interface Meta {
  icon: IconName
  tone: string
}

const BLUE = '#4f9dff'
const GREEN = '#32d74b'
const GREY = '#8e8e93'

const CATS: Record<string, Meta> = {
  food: { icon: 'utensils', tone: '#ff9f0a' },
  groceries: { icon: 'cart', tone: '#30d158' },
  transport: { icon: 'car', tone: BLUE },
  fuel: { icon: 'fuel', tone: BLUE },
  toll: { icon: 'road', tone: BLUE },
  parking: { icon: 'parking', tone: BLUE },
  maintenance: { icon: 'wrench', tone: BLUE },
  road_tax: { icon: 'file', tone: BLUE },
  insurance: { icon: 'shield', tone: BLUE },
  shopping: { icon: 'bag', tone: '#ff6482' },
  bills: { icon: 'bulb', tone: '#ffd60a' },
  rent: { icon: 'home', tone: '#bf5af2' },
  bnpl: { icon: 'card', tone: '#ff6961' },
  subscription: { icon: 'repeat', tone: '#7d7aff' },
  health: { icon: 'heart', tone: '#ff6482' },
  entertainment: { icon: 'play', tone: '#ff9f0a' },
  education: { icon: 'book', tone: '#64d2ff' },
  gift: { icon: 'gift', tone: '#d4a373' },
  travel: { icon: 'plane', tone: '#40c8e0' },
  travel_flight: { icon: 'plane', tone: '#40c8e0' },
  travel_hotel: { icon: 'home', tone: '#5e9cff' },
  travel_transport: { icon: 'car', tone: '#64d2ff' },
  travel_activity: { icon: 'flag', tone: '#30b0c7' },
  salary: { icon: 'briefcase', tone: GREEN },
  bolt: { icon: 'zap', tone: GREEN },
  grab: { icon: 'steering', tone: GREEN },
  freelance: { icon: 'laptop', tone: GREEN },
  investment: { icon: 'trend', tone: GREEN },
  dividend: { icon: 'trend', tone: GREEN },
  returns: { icon: 'trend', tone: GREEN },
  interest: { icon: 'trend', tone: GREEN },
  caruman_kwsp: { icon: 'landmark', tone: GREEN },
  other: { icon: 'dots', tone: GREY },
}

export function catMeta(id: string | null | undefined): Meta {
  return (id && CATS[id]) || CATS.other
}

const ACCOUNTS: Record<string, Meta> = {
  bank: { icon: 'landmark', tone: BLUE },
  ewallet: { icon: 'phone', tone: '#64d2ff' },
  cash: { icon: 'cash', tone: GREEN },
  credit: { icon: 'card', tone: '#ff9f0a' },
  investment: { icon: 'trend', tone: GREEN },
}

export function accountMeta(type: string): Meta {
  return ACCOUNTS[type] ?? ACCOUNTS.bank
}
