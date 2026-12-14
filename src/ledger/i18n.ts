// Simple BM/EN translation. Keys are the BM text; English comes from EN below.
// Changing language saves the choice and reloads the app, so module-level labels pick it up too.
export type Lang = 'ms' | 'en'
const KEY = 'sidecash-lang'

function readLang(): Lang {
  try {
    return localStorage.getItem(KEY) === 'en' ? 'en' : 'ms'
  } catch {
    return 'ms'
  }
}

export const lang: Lang = readLang()

export function setLang(next: Lang): void {
  try {
    localStorage.setItem(KEY, next)
  } catch {
    /* ignore */
  }
  window.location.reload()
}

/** Translate a BM string; {name} placeholders are filled from vars. */
export function t(ms: string, vars?: Record<string, string | number>): string {
  let s = lang === 'en' ? (EN[ms] ?? ms) : ms
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v))
  return s
}

const EN: Record<string, string> = {
  // nav & common
  Transaksi: 'Transactions',
  Lagi: 'More',
  Akaun: 'Accounts',
  Semak: 'Review',
  Peraturan: 'Rules',
  'Menu utama': 'Main menu',
  'Tambah rekod': 'Add entry',
  Simpan: 'Save',
  Batal: 'Cancel',
  Padam: 'Delete',
  '‹ Kembali': '‹ Back',
  'Muat semula': 'Refresh',
  'Lihat semua': 'See all',
  '+ Tambah': '+ Add',
  Keluar: 'Expense',
  Masuk: 'Income',
  Semua: 'All',
  'Bulan sebelum': 'Previous month',
  'Bulan seterusnya': 'Next month',
  Cari: 'Search',
  'Hari ini': 'Today',
  Semalam: 'Yesterday',
  // login / gate
  'Log masuk': 'Log in',
  Daftar: 'Sign up',
  'Kata laluan': 'Password',
  'Gaji, Bolt & Grab, belanja — semua dalam satu tempat.': 'Salary, Bolt & Grab, spending — all in one place.',
  'Semak email untuk sahkan akaun, kemudian log masuk.': 'Check your email to confirm the account, then log in.',
  'Sambung Supabase dulu.': 'Connect Supabase first.',
  // home
  'Hi, {name}': 'Hi, {name}',
  kau: 'there',
  'Jumlah baki': 'Total balance',
  'Tunjuk baki': 'Show balance',
  'Sorok baki': 'Hide balance',
  'Masuk bulan ni': 'Income this month',
  'Keluar bulan ni': 'Spent this month',
  'tak dikira dalam jumlah': 'not in total',
  '+ Caruman': '+ Contribution',
  'Caruman KWSP': 'EPF contribution',
  'Urus akaun': 'Manage accounts',
  Terkini: 'Recent',
  'Ke {month}': 'Go to {month}',
  'Belum ada transaksi bulan ni.': 'No transactions this month yet.',
  '{n} notification perlu disemak ›': '{n} notifications to review ›',
  // account types
  Tunai: 'Cash',
  'Kad kredit': 'Credit card',
  Simpanan: 'Savings',
  // entry sheet
  Belanja: 'Expense',
  'Duit masuk': 'Income',
  Catatan: 'Note',
  'Nama penghantar / kedai': 'Sender / shop name',
  Tarikh: 'Date',
  Masa: 'Time',
  Dari: 'From',
  Ke: 'To',
  'Jangan kira dalam laporan': "Don't count in reports",
  'Padam rekod ni?': 'Delete this entry?',
  'Pilih dua akaun berbeza': 'Pick two different accounts',
  'Pilih akaun…': 'Pick account…',
  'Jadikan transfer': 'Make it a transfer',
  'Duit ni sebenarnya pindah antara akaun sendiri? Jadikan transfer {dir}:':
    'Is this actually money moved between your own accounts? Make it a transfer {dir}:',
  ke: 'to',
  dari: 'from',
  // transactions
  'Ke mana duit pergi': 'Where it went',
  'Semua transaksi': 'All transactions',
  'Keluar sahaja': 'Expenses only',
  'Masuk sahaja': 'Income only',
  'Transfer sahaja': 'Transfers only',
  'Semua akaun': 'All accounts',
  'Cari nota, kategori, amaun': 'Search note, category, amount',
  Bersih: 'Net',
  'Tiada rekod untuk tapisan ni.': 'No entries for this filter.',
  'Tiada rekod.': 'No entries.',
  '{n} lagi': '{n} more',
  'tak dikira': 'not counted',
  auto: 'auto',
  // driver
  'Bersih Bolt & Grab': 'Bolt & Grab net',
  '{n} hari drive': '{n} days driven',
  'purata {amount}/hari': 'avg {amount}/day',
  Minyak: 'Fuel',
  Tol: 'Toll',
  'Jumlah income': 'Total income',
  'Kos (minyak + tol)': 'Costs (fuel + toll)',
  'Ikut hari': 'By day',
  'Belum ada rekod Bolt/Grab bulan ni.': 'No Bolt/Grab entries this month yet.',
  'Minyak & tol dikira dari subkategori Transport → Minyak / Tol.': 'Fuel & toll come from Transport → Fuel / Toll.',
  'Bolt {bolt} · Grab {grab} · kos {cost}': 'Bolt {bolt} · Grab {grab} · costs {cost}',
  // more
  'Semak notification': 'Review notifications',
  'Peraturan auto': 'Auto rules',
  'Setup Shortcut': 'Shortcut setup',
  '{n} akaun · baki & notification app': '{n} accounts · balances & notification apps',
  'Yang tak pasti & log terkini': 'Unsure items & recent log',
  '{n} peraturan kategori': '{n} category rules',
  'Sambung notification bank & Apple Pay': 'Connect bank notifications & Apple Pay',
  'Log masuk sebagai': 'Logged in as',
  'Log keluar': 'Log out',
  'Kunci dengan Face ID': 'Lock with Face ID',
  'Minta Face ID setiap kali buka app': 'Ask for Face ID every time the app opens',
  'Tak disokong dalam browser ni': 'Not supported in this browser',
  'Face ID dihidupkan. App akan minta Face ID bila dibuka.': 'Face ID is on. The app will ask for it when opened.',
  'Tak berjaya hidupkan Face ID': "Couldn't turn on Face ID",
  Bahasa: 'Language',
  // lock
  'Sidecash dikunci': 'Sidecash is locked',
  'Guna Face ID untuk buka.': 'Use Face ID to open.',
  'Tak berjaya. Cuba lagi.': "Didn't work. Try again.",
  'Buka dengan Face ID': 'Unlock with Face ID',
  Dibatalkan: 'Cancelled',
  // accounts
  'Akaun baru': 'New account',
  Nama: 'Name',
  'Baki permulaan (RM)': 'Opening balance (RM)',
  'Baki sebelum transaksi pertama. Kalau baki tak sama dengan bank, laraskan angka ni.':
    "Balance before the first entry. If it doesn't match your bank, adjust this.",
  'Nama app notification (pisah dengan koma)': 'Notification app names (comma separated)',
  'Notification dari app ni direkod terus ke akaun ni. Mesti sama dengan nilai "app" dalam Shortcut.':
    'Notifications from these apps are logged to this account. Must match the "app" value in the Shortcut.',
  'Nota (pilihan)': 'Note (optional)',
  'Contoh: pecahan akaun KWSP': 'e.g. EPF account breakdown',
  'Kira dalam "Jumlah baki" dan laporan bulanan': 'Count in "Total balance" and monthly reports',
  'Arkibkan (sorok dari Home)': 'Archive (hide from Home)',
  '(arkib)': '(archived)',
  'Bank atau e-wallet': 'Bank or e-wallet',
  Automatik: 'Automatic',
  'Pilih logo untuk kad ni. Fail logo diambil dari folder': 'Pick a logo for this card. Logo files come from the folder',
  'auto: {apps}': 'auto: {apps}',
  // review
  'Tiada yang perlu disemak': 'Nothing to review',
  'Log terkini': 'Recent log',
  'Belum ada notification diterima.': 'No notifications received yet.',
  Disimpan: 'Saved',
  'Perlu semak': 'Needs review',
  Diabaikan: 'Skipped',
  Pendua: 'Duplicate',
  Ralat: 'Error',
  Abaikan: 'Ignore',
  'Diabaikan secara manual': 'Ignored manually',
  // rules
  'Notification bank dipadankan dari atas ke bawah. Peraturan pertama yang padan menentukan kategori, atau abaikan notification tu.':
    'Bank notifications are matched top to bottom. The first matching rule sets the category, or skips the notification.',
  'Peraturan baru': 'New rule',
  'Perkataan dalam notification': 'Words in the notification',
  'Guna | untuk "atau". Huruf besar/kecil tak penting.': 'Use | for "or". Case doesn\'t matter.',
  'Nama (pilihan)': 'Name (optional)',
  'App (pilihan)': 'App (optional)',
  Arah: 'Direction',
  'Masuk & keluar': 'Income & expense',
  'Letak kategori': 'Set category',
  Kategori: 'Category',
  abaikan: 'skip',
  'masuk · ': 'income · ',
  'keluar · ': 'expense · ',
  '(semua)': '(all)',
  'Padam peraturan ni?': 'Delete this rule?',
  // setup
  'URL endpoint': 'Endpoint URL',
  'Salin URL': 'Copy URL',
  'Notification bank': 'Bank notifications',
  'Nilai "app" ikut akaun': '"app" value per account',
  'Lepas setup, tengok hasil di Lagi → Semak notification. Transfer antara akaun sendiri dipadankan secara automatik.':
    'After setup, check results in More → Review notifications. Transfers between your own accounts are matched automatically.',
  // months & days
  Jan: 'Jan',
  Feb: 'Feb',
  Mac: 'Mar',
  Apr: 'Apr',
  Mei: 'May',
  Jun: 'Jun',
  Jul: 'Jul',
  Ogo: 'Aug',
  Sep: 'Sep',
  Okt: 'Oct',
  Nov: 'Nov',
  Dis: 'Dec',
  Januari: 'January',
  Februari: 'February',
  April: 'April',
  Julai: 'July',
  Ogos: 'August',
  September: 'September',
  Oktober: 'October',
  November: 'November',
  Disember: 'December',
  Ahad: 'Sun',
  Isnin: 'Mon',
  Selasa: 'Tue',
  Rabu: 'Wed',
  Khamis: 'Thu',
  Jumaat: 'Fri',
  Sabtu: 'Sat',
  AHAD: 'SUN',
  ISNIN: 'MON',
  SELASA: 'TUE',
  RABU: 'WED',
  KHAMIS: 'THU',
  JUMAAT: 'FRI',
  SABTU: 'SAT',
  MAC: 'MAR',
  MEI: 'MAY',
  OGO: 'AUG',
  OKT: 'OCT',
  DIS: 'DEC',
}

/** English category names (DB stores BM names). */
const CAT_EN: Record<string, string> = {
  food: 'Food & Dining',
  groceries: 'Groceries',
  transport: 'Transport',
  fuel: 'Fuel',
  toll: 'Toll',
  parking: 'Parking',
  maintenance: 'Car service',
  road_tax: 'Road tax',
  insurance: 'Insurance',
  shopping: 'Shopping',
  bills: 'Bills & Utilities',
  rent: 'Rent',
  bnpl: 'Loans & BNPL',
  subscription: 'Subscriptions',
  health: 'Health',
  entertainment: 'Entertainment',
  education: 'Education',
  gift: 'Charity & Gifts',
  travel: 'Travel',
  salary: 'Salary',
  bolt: 'Bolt',
  grab: 'Grab',
  freelance: 'Freelance',
  investment: 'Investment',
  dividend: 'Dividend',
  returns: 'Returns',
  interest: 'Interest / Profit',
  caruman_kwsp: 'EPF contribution',
  other: 'Other',
}

export function catLabel(id: string, fallback: string): string {
  return lang === 'en' ? (CAT_EN[id] ?? fallback) : fallback
}
