// Notes written by Sidecash itself (ingest, connector, adjustments) are stored in BM.
// Show them in the app's language; notes the user or the bank wrote are left as they are.
import { lang } from './i18n'

const EN_RULES: [RegExp, string][] = [
  [/^Reload kad TNG \(tol\)$/, 'TNG card reload (toll)'],
  [/^Bayaran tol$/, 'Toll payment'],
  [/^Auto: tambah duit sebelum bayar$/, 'Auto: top-up before paying'],
  [/^Auto: tambah duit ke (.+) sebelum bayar$/, 'Auto: top-up to $1 before paying'],
  [/^Auto: transfer antara akaun sendiri$/, 'Auto: transfer between own accounts'],
  [/^Auto: ke (.+) \(tiada notification duit masuk\)$/, 'Auto: to $1 (no money-in alert)'],
  [/^Auto: ke (.+)$/, 'Auto: to $1'],
  [/^Pelarasan baki · semakan mingguan$/, 'Balance adjustment · weekly check'],
  [/^Pelarasan baki permulaan\b.*$/, 'Opening balance adjustment'],
  [/^Pelarasan baki$/, 'Balance adjustment'],
  [/^Bayaran balik dari (.+)$/, 'Repayment from $1'],
  [/^Bayar balik (.+)$/, 'Repaid $1'],
  [/^Pinjam dari (.+)$/, 'Borrowed from $1'],
  [/^Pinjamkan (.+)$/, 'Lent to $1'],
]

/** A stored note as it should read in the current language. */
export function noteLabel(note: string | null | undefined): string {
  const n = note ?? ''
  if (lang !== 'en' || !n) return n
  for (const [re, en] of EN_RULES) if (re.test(n)) return n.replace(re, en)
  return n
}

/** Back to the stored text when the user saves a note they didn't change. */
export function noteToStore(shown: string, original: string | null | undefined): string {
  return original != null && shown === noteLabel(original) ? original : shown
}
