import { useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { catLabel, lang, t } from '../i18n'
import { Badge, Icon } from '../icons'
import { catMeta } from '../meta'
import { shrink } from '../scan'
import { round2 } from '../stats'
import { monthKeyNow, monthLabel, nowParts, shiftMonth } from '../time'
import { LedgerGate, money, Sheet } from '../ui'
import { useLedger } from '../useLedger'
import { StillYoursCard } from '../StillYours'
import {
  billDue,
  billMonthly,
  monthPlan,
  loanLeft,
  loanNextDue,
  loanOwed,
  monthsBetween,
  savingState,
  useGoals,
  type Bill,
  type Budget,
  type ExpectedIncome,
  type Goal,
  type GoalsApi,
  type Iou,
  type Loan,
  type Person,
  type SavingMonth,
  type SavingPlan,
} from '../goals'

const LOCALE = lang === 'en' ? 'en-MY' : 'ms-MY'
const fmtDay = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString(LOCALE, { day: 'numeric', month: 'short' })

export function GoalsPage() {
  return (
    <LedgerGate>
      <GoalsInner />
    </LedgerGate>
  )
}

type SheetState =
  | { kind: 'budget'; item: Budget | null }
  | { kind: 'bill'; item: Bill | null; sub?: boolean }
  | { kind: 'payBill'; item: Bill }
  | { kind: 'goal'; item: Goal | null }
  | { kind: 'loan'; item: Loan | null }
  | { kind: 'payLoan'; item: Loan }
  | { kind: 'iou'; person?: Person }
  | { kind: 'person'; item: Person }
  | { kind: 'expected'; item: ExpectedIncome | null }
  | { kind: 'arrive'; item: ExpectedIncome }
  | { kind: 'savingPlan'; item: SavingPlan | null }
  | { kind: 'savingMonth'; item: SavingMonth }
  | null

function GoalsInner() {
  const g = useGoals()
  const { accountName, balances } = useLedger()
  const [sheet, setSheet] = useState<SheetState>(null)
  const [seg, setSeg] = useState<'spend' | 'save' | 'owe' | 'people'>('spend')
  const refs = { spend: useRef<HTMLDivElement>(null), save: useRef<HTMLDivElement>(null), owe: useRef<HTMLDivElement>(null), people: useRef<HTMLDivElement>(null) }
  const month = monthKeyNow()
  const today = nowParts().date
  const [y, m] = month.split('-').map(Number)
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const daysLeft = daysInMonth - Number(today.slice(8)) + 1

  // ── derived ──
  const spentOn = (cat: string) => round2(g.monthSpend.filter((x) => x.category_id === cat || x.subcategory_id === cat).reduce((s, x) => s + x.amount, 0))
  const budgetTotal = g.budgets.reduce((s, b) => s + b.amount, 0)
  const budgetLeft = round2(g.budgets.reduce((s, b) => s + Math.max(0, b.amount - spentOn(b.category_id)), 0))

  const paidLoan = (l: Loan) => g.loanPayments.some((p) => p.loan_id === l.id && p.month === month)
  const loanMonthly = round2(g.loans.reduce((s, l) => s + l.monthly_payment, 0))
  const billMonthlyTotal = round2(g.bills.reduce((s, b) => s + billMonthly(b), 0))
  const owedTotal = round2(g.loans.reduce((s, l) => s + loanOwed(l), 0))
  const paidBill = (b: Bill) => g.billPayments.find((p) => p.bill_id === b.id)

  // A goal linked to an account (e.g. Emergency Fund → myASNB) follows that account's balance.
  const savedOf = (goal: Goal) =>
    goal.account_id
      ? round2(balances.find((b) => b.id === goal.account_id)?.balance ?? 0)
      : round2(g.goalEntries.filter((e) => e.goal_id === goal.id).reduce((s, e) => s + e.amount, 0))
  const savedThisMonth = (goal: Goal) =>
    round2(g.goalEntries.filter((e) => e.goal_id === goal.id && e.occurred_at.slice(0, 7) === month).reduce((s, e) => s + e.amount, 0))
  const savedTotal = round2(g.goals.reduce((s, x) => s + savedOf(x), 0))

  const savingMissed = g.savingMonths.filter((x) => savingState(x, month) === 'missed').length

  const people = useMemo(() => {
    return g.people
      .map((p) => {
        const open = g.ious.filter((r) => r.person_id === p.id && r.amount_left > 0)
        const owesMe = round2(open.filter((r) => r.direction === 'owed_to_me').reduce((s, r) => s + r.amount_left, 0))
        const iOwe = round2(open.filter((r) => r.direction === 'i_owe').reduce((s, r) => s + r.amount_left, 0))
        return { p, open, owesMe, iOwe }
      })
      .filter((x) => x.open.length)
  }, [g.people, g.ious])
  const plan = useMemo(
    () => monthPlan(g, new Set(balances.filter((b) => b.in_total === false).map((b) => b.id)), month),
    [g, balances, month],
  )
  const arrivedOf = (e: ExpectedIncome) => g.arrivals.find((a) => a.expected_id === e.id && a.month === month)
  const owedToMe = round2(people.reduce((s, x) => s + x.owesMe, 0))
  const iOweTotal = round2(people.reduce((s, x) => s + x.iOwe, 0))
  const net = round2(owedToMe - iOweTotal)

  const go = (k: typeof seg) => {
    setSeg(k)
    refs[k].current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  if (g.error === 'migration') {
    return (
      <div className="stack">
        <div className="top">
          <h1>{t('Matlamat')}</h1>
        </div>
        <div className="card">
          <p>{t('Jalankan supabase/migration_005_goals.sql dalam Supabase SQL Editor dulu, kemudian buka semula page ni.')}</p>
        </div>
      </div>
    )
  }

  const bills = [...g.bills].sort((a, b) => billDue(a).localeCompare(billDue(b)))
  const subs = bills.filter((b) => b.kind === 'subscription')
  const plainBills = bills.filter((b) => b.kind === 'bill')

  return (
    <div className="stack">
      <StillYoursCard plan={plan} />
      <div className="goals-head">
        <span className="muted small">{t('Perlu dibayar setiap bulan')}</span>
        <strong>{money(round2(loanMonthly + billMonthlyTotal))}</strong>
        <span className="muted small">
          {t('{a} pinjaman · {b} bil & langganan', { a: money(loanMonthly), b: money(billMonthlyTotal) })}
        </span>
      </div>

      <div className="goals-seg">
        {(
          [
            ['spend', t('Belanja')],
            ['save', t('Simpan')],
            ['owe', t('Hutang')],
            ['people', t('Orang')],
          ] as const
        ).map(([k, label]) => (
          <button key={k} type="button" className={seg === k ? 'on' : ''} onClick={() => go(k)}>
            {label}
          </button>
        ))}
      </div>

      {g.error ? <div className="card" style={{ color: 'var(--red)' }}>{g.error}</div> : null}

      {/* ───── Budgets ───── */}
      <div ref={refs.spend} className="goals-anchor" />
      {/* ───── Expected income ───── */}
      <Section
        title={t('Pendapatan dijangka')}
        right={g.expected.length ? t('{a}/bln', { a: money(round2(g.expected.reduce((s, e) => s + e.amount, 0))) }) : ''}
        onAdd={() => setSheet({ kind: 'expected', item: null })}
      >
        {g.expectedMissing ? (
          <Empty text={t('Jalankan supabase/migration_010_expected_income.sql dalam Supabase SQL Editor untuk guna bahagian ni.')} />
        ) : g.expected.length ? (
          g.expected.map((e) => {
            const got = arrivedOf(e)
            const due = `${month}-${String(Math.min(e.day, daysInMonth)).padStart(2, '0')}`
            return (
              <div key={e.id} className="row">
                <button type="button" className="row" style={{ padding: 0, flex: 1, minWidth: 0 }} onClick={() => setSheet({ kind: 'expected', item: e })}>
                  <Badge name={catMeta(e.category_id).icon} tone={catMeta(e.category_id).tone} />
                  <span className="row__main">
                    <span className="row__title" style={{ display: 'block' }}>
                      {e.name}
                    </span>
                    <span className="row__meta" style={{ display: 'block' }}>
                      {got ? t('Masuk {a}', { a: money(got.amount) }) : t('Dijangka {d}', { d: fmtDay(due) })}
                      {e.account_id ? ` · ${accountName(e.account_id)}` : ''}
                    </span>
                  </span>
                  <span className="row__right">{money(e.amount)}</span>
                </button>
                {got ? (
                  <button type="button" className="paid-pill" onClick={() => setSheet({ kind: 'arrive', item: e })}>
                    <Icon name="check" size={13} /> {t('Dah masuk')}
                  </button>
                ) : (
                  <button type="button" className="pay-btn" onClick={() => setSheet({ kind: 'arrive', item: e })}>
                    {t('Masuk')}
                  </button>
                )}
              </div>
            )
          })
        ) : (
          <Empty text={t('Tambah gaji kau. Bila gaji masuk, tekan Masuk.')} />
        )}
      </Section>

      <Section title={t('Budget bulanan')} right={g.budgets.length ? t('{a} lagi', { a: money(budgetLeft) }) : ''} onAdd={() => setSheet({ kind: 'budget', item: null })}>
        {g.budgets.length ? (
          <>
            <p className="small muted">
              {t('{a} bajet · {n} hari lagi', { a: money(budgetTotal), n: daysLeft })}
            </p>
            <div className="rings">
              {g.budgets.map((b) => {
                const spent = spentOn(b.category_id)
                const pct = Math.round((spent / b.amount) * 100)
                return (
                  <button key={b.id} type="button" className="ring-item" onClick={() => setSheet({ kind: 'budget', item: b })}>
                    <Ring pct={pct} color={pct > 100 ? 'var(--red)' : pct > 80 ? '#ffb340' : '#fff'} />
                    <b>{b.name}</b>
                    <span className="small muted">{spent > b.amount ? t('Lebih {a}', { a: money(round2(spent - b.amount)) }) : t('{a} lagi', { a: money(round2(b.amount - spent)) })}</span>
                  </button>
                )
              })}
            </div>
          </>
        ) : (
          <Empty text={t('Tiada budget. Hadkan belanja ikut kategori setiap bulan.')} />
        )}
      </Section>

      {/* ───── Bills & subscriptions ───── */}
      <Section title={t('Bil')} right={plainBills.length ? t('{a}/bln', { a: money(round2(plainBills.reduce((s, b) => s + billMonthly(b), 0))) }) : ''} onAdd={() => setSheet({ kind: 'bill', item: null })}>
        {plainBills.length ? plainBills.map((b) => <BillRow key={b.id} b={b} paid={paidBill(b)?.amount} accountName={accountName} onOpen={() => setSheet({ kind: 'bill', item: b })} onPay={() => setSheet({ kind: 'payBill', item: b })} />) : <Empty text={t('Tiada bil.')} />}
      </Section>

      <Section title={t('Langganan')} right={subs.length ? t('{a}/bln', { a: money(round2(subs.reduce((s, b) => s + billMonthly(b), 0))) }) : ''} onAdd={() => setSheet({ kind: 'bill', item: null, sub: true })}>
        {subs.length ? (
          subs.map((b) => <BillRow key={b.id} b={b} paid={paidBill(b)?.amount} accountName={accountName} onOpen={() => setSheet({ kind: 'bill', item: b })} onPay={() => setSheet({ kind: 'payBill', item: b })} />)
        ) : (
          <Empty text={t('Tiada langganan. Jejak pembaharuan dan kos bulanan.')} />
        )}
      </Section>

      {/* ───── Savings goals ───── */}
      <div ref={refs.save} className="goals-anchor" />
      <Section title={t('Simpanan')} right={g.goals.length ? t('{a} disimpan', { a: money(savedTotal) }) : ''} onAdd={() => setSheet({ kind: 'goal', item: null })}>
        {g.goals.length ? (
          g.goals.map((goal) => {
            const saved = savedOf(goal)
            const pct = Math.min(100, Math.round((saved / goal.target) * 100))
            const thisMonth = savedThisMonth(goal)
            return (
              <button key={goal.id} type="button" className="row" onClick={() => setSheet({ kind: 'goal', item: goal })}>
                <Ring pct={pct} small color="var(--green)" />
                <span className="row__main">
                  <span className="row__title" style={{ display: 'block' }}>
                    {goal.name}
                  </span>
                  <span className="row__meta" style={{ display: 'block' }}>
                    {goal.account_id ? `${t('Ikut {acc}', { acc: accountName(goal.account_id) })} · ` : ''}
                    {goal.deadline ? t('Sasaran {d}', { d: fmtDay(goal.deadline) }) : t('Tiada tarikh akhir')}
                    {thisMonth && !goal.account_id ? <span style={{ color: 'var(--green)' }}> · +{money(thisMonth)} {t('bulan ni')}</span> : null}
                  </span>
                </span>
                <span className="row__right" style={{ textAlign: 'right' }}>
                  <b>{money(saved)}</b>
                  <span className="small muted" style={{ display: 'block' }}>
                    {t('{p}% daripada {a}', { p: pct, a: money(goal.target) })}
                  </span>
                </span>
              </button>
            )
          })
        ) : (
          <Empty text={t('Tiada simpanan. Tetapkan sasaran dan jejak kemajuan.')} />
        )}
      </Section>

      {/* ───── Monthly saving plans ───── */}
      <Section
        title={t('Jadual simpanan')}
        right={savingMissed ? <span style={{ color: 'var(--red)' }}>{t('{n} terlepas', { n: savingMissed })}</span> : ''}
        onAdd={() => setSheet({ kind: 'savingPlan', item: null })}
      >
        {g.savingMissing ? (
          <Empty text={t('Jalankan supabase/migration_011_saving_plans.sql dalam Supabase SQL Editor untuk guna bahagian ni.')} />
        ) : g.savingPlans.length ? (
          g.savingPlans.map((p) => (
            <SavingPlanBlock
              key={p.id}
              plan={p}
              months={g.savingMonths.filter((x) => x.plan_id === p.id)}
              onOpen={() => setSheet({ kind: 'savingPlan', item: p })}
              onMonth={(x) => setSheet({ kind: 'savingMonth', item: x })}
            />
          ))
        ) : (
          <Empty text={t('Tetapkan berapa nak simpan setiap bulan, dan tick bila dah simpan. Bulan yang terlepas jadi merah.')} />
        )}
      </Section>

      {/* ───── Loans & BNPL ───── */}
      <div ref={refs.owe} className="goals-anchor" />
      <Section title={t('Pinjaman & BNPL')} right={g.loans.length ? t('{a} baki', { a: money(owedTotal) }) : ''} onAdd={() => setSheet({ kind: 'loan', item: null })}>
        {g.loans.length ? (
          g.loans.map((l) => {
            const left = loanLeft(l)
            const next = loanNextDue(l, paidLoan(l))
            return (
              <button key={l.id} type="button" className="row" onClick={() => setSheet({ kind: 'loan', item: l })}>
                <LoanLogo loan={l} />
                <span className="row__main">
                  <span className="row__title" style={{ display: 'block' }}>
                    {l.name}
                  </span>
                  <span className="row__meta" style={{ display: 'block' }}>
                    {left != null ? t('{a} daripada {b} dibayar', { a: l.paid_count, b: l.tenure_months ?? 0 }) : t('Baki berjalan')}
                    {next ? ` · ${t('due {d}', { d: fmtDay(next) })}` : ''}
                  </span>
                </span>
                <span className="row__right" style={{ textAlign: 'right' }}>
                  <b>{money(loanOwed(l))}</b>
                  {l.monthly_payment ? (
                    <span className="small muted" style={{ display: 'block' }}>
                      {t('{a}/bln', { a: money(l.monthly_payment) })}
                    </span>
                  ) : null}
                </span>
              </button>
            )
          })
        ) : (
          <Empty text={t('Tiada pinjaman.')} />
        )}
      </Section>

      {/* ───── Who owes who ───── */}
      <div ref={refs.people} className="goals-anchor" />
      <Section
        title={t('Siapa hutang siapa')}
        right={people.length ? (net < 0 ? t('Kau hutang {a} bersih', { a: money(-net) }) : t('Orang hutang kau {a} bersih', { a: money(net) })) : ''}
        onAdd={() => setSheet({ kind: 'iou' })}
      >
        {people.length ? (
          <>
            {owedToMe ? <SubHead label={t('Orang hutang kau')} value={`+${money(owedToMe)}`} color="var(--green)" /> : null}
            {people
              .filter((x) => x.owesMe)
              .map((x) => (
                <PersonRow key={x.p.id} name={x.p.name} note={x.open.find((r) => r.direction === 'owed_to_me')?.description} amount={`+${money(x.owesMe)}`} sub={t('hutang kau')} color="var(--green)" onClick={() => setSheet({ kind: 'person', item: x.p })} />
              ))}
            {iOweTotal ? <SubHead label={t('Kau hutang')} value={money(iOweTotal)} /> : null}
            {people
              .filter((x) => x.iOwe)
              .map((x) => (
                <PersonRow key={x.p.id} name={x.p.name} note={x.open.find((r) => r.direction === 'i_owe')?.description} amount={money(x.iOwe)} sub={t('kau hutang')} onClick={() => setSheet({ kind: 'person', item: x.p })} />
              ))}
          </>
        ) : (
          <Empty text={t('Tiada hutang terbuka.')} />
        )}
      </Section>

      {sheet?.kind === 'budget' ? <BudgetForm g={g} item={sheet.item} onClose={() => setSheet(null)} /> : null}
      {sheet?.kind === 'bill' ? <BillForm g={g} item={sheet.item} sub={sheet.sub} onClose={() => setSheet(null)} /> : null}
      {sheet?.kind === 'payBill' ? <PayBillSheet g={g} bill={sheet.item} onClose={() => setSheet(null)} /> : null}
      {sheet?.kind === 'goal' ? <GoalForm g={g} item={sheet.item} saved={sheet.item ? savedOf(sheet.item) : 0} onClose={() => setSheet(null)} /> : null}
      {sheet?.kind === 'loan' ? <LoanForm g={g} item={sheet.item} onPay={(l) => setSheet({ kind: 'payLoan', item: l })} onClose={() => setSheet(null)} /> : null}
      {sheet?.kind === 'payLoan' ? <PayLoanSheet g={g} loan={sheet.item} onClose={() => setSheet(null)} /> : null}
      {sheet?.kind === 'iou' ? <IouForm g={g} person={sheet.person} onClose={() => setSheet(null)} /> : null}
      {sheet?.kind === 'expected' ? <ExpectedForm g={g} item={sheet.item} onClose={() => setSheet(null)} /> : null}
      {sheet?.kind === 'arrive' ? <ArriveSheet g={g} item={sheet.item} arrived={arrivedOf(sheet.item)?.amount} onClose={() => setSheet(null)} /> : null}
      {sheet?.kind === 'savingPlan' ? (
        <SavingPlanForm g={g} item={sheet.item} months={g.savingMonths.filter((x) => x.plan_id === sheet.item?.id)} onClose={() => setSheet(null)} />
      ) : null}
      {sheet?.kind === 'savingMonth' ? (
        <SavingMonthSheet g={g} item={sheet.item} name={g.savingPlans.find((p) => p.id === sheet.item.plan_id)?.name ?? ''} onClose={() => setSheet(null)} />
      ) : null}
      {sheet?.kind === 'person' ? <PersonSheet g={g} person={sheet.item} onAdd={() => setSheet({ kind: 'iou', person: sheet.item })} onClose={() => setSheet(null)} /> : null}
    </div>
  )
}

// ───────────────────────── small pieces ─────────────────────────

function Section({ title, right, onAdd, children }: { title: string; right?: ReactNode; onAdd: () => void; children: ReactNode }) {
  return (
    <div className="card goals-card">
      <div className="goals-card__head">
        <span className="goals-card__title">{title}</span>
        <span className="goals-card__right">{right}</span>
        <button type="button" className="goals-card__add" onClick={onAdd} aria-label={t('Tambah')}>
          +
        </button>
      </div>
      {children}
    </div>
  )
}

function Empty({ text }: { text: string }) {
  return <p className="small muted" style={{ padding: '4px 0 2px' }}>{text}</p>
}

function SubHead({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div className="goals-subhead">
      <span>{label}</span>
      <span style={{ color }}>{value}</span>
    </div>
  )
}

function PersonRow({ name, note, amount, sub, color, onClick }: { name: string; note?: string; amount: string; sub: string; color?: string; onClick: () => void }) {
  return (
    <button type="button" className="row" onClick={onClick}>
      <span className="avatar" style={{ width: 38, height: 38, color: color ?? 'var(--muted)' }}>
        {name[0]?.toUpperCase()}
      </span>
      <span className="row__main">
        <span className="row__title" style={{ display: 'block' }}>
          {name}
        </span>
        {note ? (
          <span className="row__meta" style={{ display: 'block' }}>
            {note}
          </span>
        ) : null}
      </span>
      <span className="row__right" style={{ textAlign: 'right' }}>
        <b style={{ color }}>{amount}</b>
        <span className="small muted" style={{ display: 'block' }}>
          {sub}
        </span>
      </span>
    </button>
  )
}

function LoanLogo({ loan }: { loan: Loan }) {
  if (loan.logo_url) return <span className="loan-logo" style={{ backgroundImage: `url(${loan.logo_url})` }} />
  return <Badge name={loan.kind === 'loan' ? 'landmark' : 'card'} tone={loan.kind === 'loan' ? '#4f9dff' : '#ff6b6b'} />
}

function Ring({ pct, color, small }: { pct: number; color: string; small?: boolean }) {
  const size = small ? 38 : 64
  const r = small ? 15 : 27
  const c = 2 * Math.PI * r
  const p = Math.max(0, Math.min(100, pct))
  return (
    <span className="ring" style={{ width: size, height: size }}>
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth={small ? 3.5 : 5} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={small ? 3.5 : 5}
          strokeLinecap="round"
          strokeDasharray={`${(p / 100) * c} ${c}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      {!small ? <span className="ring__pct">{pct}%</span> : null}
    </span>
  )
}

function BillRow({ b, paid, accountName, onOpen, onPay }: { b: Bill; paid?: number; accountName: (id: string | null) => string; onOpen: () => void; onPay: () => void }) {
  const due = billDue(b)
  const overdue = !paid && due < nowParts().date
  return (
    <div className="row">
      <button type="button" className="row" style={{ padding: 0, flex: 1, minWidth: 0 }} onClick={onOpen}>
        <Badge name={catMeta(b.category_id).icon} tone={catMeta(b.category_id).tone} />
        <span className="row__main">
          <span className="row__title" style={{ display: 'block' }}>
            {b.name}
          </span>
          <span className="row__meta" style={{ display: 'block', color: overdue ? 'var(--red)' : undefined }}>
            {overdue ? t('Lewat · ') : ''}
            {t('due {d}', { d: fmtDay(due) })}
            {b.account_id ? ` · ${accountName(b.account_id)}` : ''}
          </span>
        </span>
        <span className="row__right">{b.amount != null ? money(b.amount) : paid ? money(paid) : t('Berubah')}</span>
      </button>
      {paid != null ? (
        <span className="paid-pill">
          <Icon name="check" size={13} /> {t('Dibayar')}
        </span>
      ) : (
        <button type="button" className="pay-btn" onClick={onPay}>
          {t('Bayar')}
        </button>
      )}
    </div>
  )
}

/** One plan: its name and total, then a cell per month (green done, amber part, red missed). */
function SavingPlanBlock({ plan, months, onOpen, onMonth }: { plan: SavingPlan; months: SavingMonth[]; onOpen: () => void; onMonth: (x: SavingMonth) => void }) {
  const saved = round2(months.reduce((s, x) => s + (x.saved ?? 0), 0))
  const target = round2(months.reduce((s, x) => s + x.target, 0))
  const word = { done: t('dah simpan'), partial: t('separuh'), missed: t('terlepas'), now: t('bulan ni'), later: t('akan datang') }
  return (
    <div className="saving">
      <button type="button" className="saving__head" onClick={onOpen}>
        <b>{plan.name}</b>
        <span className="small muted">
          {money(saved)} / {money(target)}
        </span>
      </button>
      <div className="saving__grid">
        {months.map((x) => {
          const st = savingState(x)
          return (
            <button key={x.id} type="button" className={`saving__cell saving__cell--${st}`} aria-label={`${plan.name}, ${monthLabel(x.month)}, ${word[st]}`} onClick={() => onMonth(x)}>
              <span className="saving__month">{monthLabel(x.month).replace(/ 20(\d\d)$/, " '$1")}</span>
              <span className="saving__mark">{st === 'done' || st === 'partial' ? <Icon name="check" size={15} /> : st === 'missed' ? '✕' : st === 'now' ? 'Tick' : '–'}</span>
              <span className="saving__amt">{(x.saved ?? x.target).toLocaleString('en-MY')}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

function AccountSelect({ value, onChange, allowNone }: { value: string; onChange: (v: string) => void; allowNone?: boolean }) {
  const { accounts } = useLedger()
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)}>
      {allowNone ? <option value="">{t('Tiada (rekod sahaja)')}</option> : null}
      {accounts
        .filter((a) => !a.archived)
        .map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
    </select>
  )
}

function CategorySelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { categories } = useLedger()
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)}>
      {categories
        .filter((c) => c.kind !== 'income')
        .map((c) => (
          <option key={c.id} value={c.id}>
            {c.parent_id ? '   ↳ ' : ''}
            {catLabel(c.id, c.name)}
          </option>
        ))}
    </select>
  )
}

function useBusy() {
  const [busy, setBusy] = useState(false)
  const wrap = (fn: () => Promise<unknown>, done: () => void) => async (e?: FormEvent) => {
    e?.preventDefault()
    setBusy(true)
    try {
      await fn()
      done()
    } catch {
      /* shown in page */
    } finally {
      setBusy(false)
    }
  }
  return { busy, wrap }
}

// ───────────────────────── forms ─────────────────────────

function BudgetForm({ g, item, onClose }: { g: GoalsApi; item: Budget | null; onClose: () => void }) {
  const { categories } = useLedger()
  const [cat, setCat] = useState(item?.category_id ?? 'food')
  const [amount, setAmount] = useState(item ? String(item.amount) : '')
  const { busy, wrap } = useBusy()
  const name = catLabel(cat, categories.find((c) => c.id === cat)?.name ?? cat)
  return (
    <Sheet title={item ? t('Edit budget') : t('Budget baru')} onClose={onClose}>
      <form className="stack" onSubmit={wrap(() => g.saveBudget({ id: item?.id, name, category_id: cat, amount: Number(amount) }), onClose)}>
        <label className="field">
          {t('Kategori')}
          <CategorySelect value={cat} onChange={setCat} />
        </label>
        <label className="amount">
          <span>RM</span>
          <input inputMode="decimal" type="number" step="0.01" min="1" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} required />
        </label>
        <p className="small faint">{t('Had sebulan. Dikira semula setiap 1hb.')}</p>
        <button type="submit" className="btn btn--primary btn--block" disabled={busy}>
          {t('Simpan')}
        </button>
        {item ? (
          <button type="button" className="btn btn--danger btn--block" onClick={wrap(() => g.deleteBudget(item.id), onClose)}>
            {t('Padam budget')}
          </button>
        ) : null}
      </form>
    </Sheet>
  )
}

function BillForm({ g, item, sub, onClose }: { g: GoalsApi; item: Bill | null; sub?: boolean; onClose: () => void }) {
  const isSub = item ? item.kind === 'subscription' : Boolean(sub)
  const [f, setF] = useState({
    name: item?.name ?? '',
    amount: item?.amount != null ? String(item.amount) : '',
    varies: item ? item.amount == null : false,
    cycle: item?.cycle ?? 'monthly',
    due_day: String(item?.due_day ?? 1),
    due_month: String(item?.due_month ?? new Date().getMonth() + 1),
    category_id: item?.category_id ?? (isSub ? 'subscription' : 'bills'),
    account_id: item?.account_id ?? '',
  })
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }))
  const { busy, wrap } = useBusy()
  const save = () =>
    g.saveBill({
      id: item?.id,
      name: f.name.trim(),
      kind: isSub ? 'subscription' : 'bill',
      amount: f.varies || !f.amount ? null : Number(f.amount),
      cycle: f.cycle as Bill['cycle'],
      due_day: Number(f.due_day),
      due_month: f.cycle === 'yearly' ? Number(f.due_month) : null,
      category_id: f.category_id,
      account_id: f.account_id || null,
    })
  return (
    <Sheet title={item ? t('Edit') : isSub ? t('Langganan baru') : t('Bil baru')} onClose={onClose}>
      <form className="stack" onSubmit={wrap(save, onClose)}>
        <label className="field">
          {t('Nama')}
          <input value={f.name} onChange={(e) => set('name', e.target.value)} placeholder={isSub ? 'Netflix' : 'TNB'} required />
        </label>
        <div className="grid2">
          <label className="field">
            {t('Amaun (RM)')}
            <input inputMode="decimal" type="number" step="0.01" min="0" value={f.amount} disabled={f.varies} onChange={(e) => set('amount', e.target.value)} />
          </label>
          <label className="field">
            {t('Kitaran')}
            <select value={f.cycle} onChange={(e) => set('cycle', e.target.value as Bill['cycle'])}>
              <option value="monthly">{t('Bulanan')}</option>
              <option value="yearly">{t('Tahunan')}</option>
            </select>
          </label>
        </div>
        <label className="check">
          <input type="checkbox" checked={f.varies} onChange={(e) => set('varies', e.target.checked)} />
          {t('Amaun berubah setiap bulan')}
        </label>
        <div className="grid2">
          <label className="field">
            {t('Hari due')}
            <input type="number" min="1" max="31" value={f.due_day} onChange={(e) => set('due_day', e.target.value)} />
          </label>
          {f.cycle === 'yearly' ? (
            <label className="field">
              {t('Bulan')}
              <input type="number" min="1" max="12" value={f.due_month} onChange={(e) => set('due_month', e.target.value)} />
            </label>
          ) : (
            <label className="field">
              {t('Akaun')}
              <AccountSelect value={f.account_id} onChange={(v) => set('account_id', v)} allowNone />
            </label>
          )}
        </div>
        <label className="field">
          {t('Kategori')}
          <CategorySelect value={f.category_id} onChange={(v) => set('category_id', v)} />
        </label>
        <button type="submit" className="btn btn--primary btn--block" disabled={busy}>
          {t('Simpan')}
        </button>
        {item ? (
          <button type="button" className="btn btn--danger btn--block" onClick={wrap(() => g.deleteBill(item.id), onClose)}>
            {t('Padam')}
          </button>
        ) : null}
      </form>
    </Sheet>
  )
}

function PayBillSheet({ g, bill, onClose }: { g: GoalsApi; bill: Bill; onClose: () => void }) {
  const [amount, setAmount] = useState(bill.amount != null ? String(bill.amount) : '')
  const [account, setAccount] = useState(bill.account_id ?? '')
  const [date, setDate] = useState(nowParts().date)
  const { busy, wrap } = useBusy()
  return (
    <Sheet title={t('Bayar {name}', { name: bill.name })} onClose={onClose}>
      <form className="stack" onSubmit={wrap(() => g.payBill(bill, Number(amount), account || null, date), onClose)}>
        <label className="amount">
          <span>RM</span>
          <input inputMode="decimal" type="number" step="0.01" min="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} required autoFocus />
        </label>
        <div className="grid2">
          <label className="field">
            {t('Dari akaun')}
            <AccountSelect value={account} onChange={setAccount} allowNone />
          </label>
          <label className="field">
            {t('Tarikh')}
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
        </div>
        <p className="small faint">{t('Rekod belanja akan ditambah dan bil ditanda dibayar untuk bulan ni.')}</p>
        <button type="submit" className="btn btn--primary btn--block" disabled={busy}>
          {t('Bayar')}
        </button>
        <button type="button" className="btn btn--block" disabled={busy || !amount} onClick={wrap(() => g.markBillPaid(bill, Number(amount)), onClose)}>
          {t('Dah bayar (rekod dah ada)')}
        </button>
      </form>
    </Sheet>
  )
}

function ExpectedForm({ g, item, onClose }: { g: GoalsApi; item: ExpectedIncome | null; onClose: () => void }) {
  const { categories } = useLedger()
  const [f, setF] = useState({
    name: item?.name ?? t('Gaji'),
    amount: item ? String(item.amount) : '',
    day: String(item?.day ?? 25),
    account_id: item?.account_id ?? '',
    category_id: item?.category_id ?? 'salary',
  })
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }))
  const { busy, wrap } = useBusy()
  const save = () =>
    g.saveExpected({
      id: item?.id,
      name: f.name.trim(),
      amount: Number(f.amount),
      day: Number(f.day),
      account_id: f.account_id || null,
      category_id: f.category_id,
    })
  return (
    <Sheet title={item ? t('Edit') : t('Pendapatan dijangka')} onClose={onClose}>
      <form className="stack" onSubmit={wrap(save, onClose)}>
        <label className="field">
          {t('Nama')}
          <input value={f.name} onChange={(e) => set('name', e.target.value)} required />
        </label>
        <label className="amount">
          <span>RM</span>
          <input inputMode="decimal" type="number" step="0.01" min="1" placeholder="0.00" value={f.amount} onChange={(e) => set('amount', e.target.value)} required />
        </label>
        <div className="grid2">
          <label className="field">
            {t('Hari masuk')}
            <input type="number" min="1" max="31" value={f.day} onChange={(e) => set('day', e.target.value)} />
          </label>
          <label className="field">
            {t('Masuk ke akaun')}
            <AccountSelect value={f.account_id} onChange={(v) => set('account_id', v)} allowNone />
          </label>
        </div>
        <label className="field">
          {t('Kategori')}
          <select value={f.category_id} onChange={(e) => set('category_id', e.target.value)}>
            {categories
              .filter((c) => c.kind !== 'expense')
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.parent_id ? '   ↳ ' : ''}
                  {catLabel(c.id, c.name)}
                </option>
              ))}
          </select>
        </label>
        <p className="small faint">{t('Amaun anggaran. Bila duit masuk, kau boleh tukar amaun sebenar.')}</p>
        <button type="submit" className="btn btn--primary btn--block" disabled={busy}>
          {t('Simpan')}
        </button>
        {item ? (
          <button type="button" className="btn btn--danger btn--block" onClick={wrap(() => g.deleteExpected(item.id), onClose)}>
            {t('Padam')}
          </button>
        ) : null}
      </form>
    </Sheet>
  )
}

function ArriveSheet({ g, item, arrived, onClose }: { g: GoalsApi; item: ExpectedIncome; arrived?: number; onClose: () => void }) {
  const [amount, setAmount] = useState(String(arrived ?? item.amount))
  const [account, setAccount] = useState(item.account_id ?? '')
  const [date, setDate] = useState(nowParts().date)
  const { busy, wrap } = useBusy()
  if (arrived != null) {
    return (
      <Sheet title={item.name} onClose={onClose}>
        <div className="stack">
          <p>{t('Dah masuk bulan ni: {a}.', { a: money(arrived) })}</p>
          <p className="small faint">{t('Buat asal hanya buang tanda "dah masuk". Rekod duit masuk (kalau ada) kekal dalam Transaksi.')}</p>
          <button type="button" className="btn btn--block" disabled={busy} onClick={wrap(() => g.undoArrived(item), onClose)}>
            {t('Buat asal')}
          </button>
        </div>
      </Sheet>
    )
  }
  return (
    <Sheet title={t('{name} dah masuk?', { name: item.name })} onClose={onClose}>
      <form className="stack" onSubmit={wrap(() => g.arriveIncome(item, Number(amount), account || null, date), onClose)}>
        <label className="amount">
          <span>RM</span>
          <input inputMode="decimal" type="number" step="0.01" min="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} required autoFocus />
        </label>
        <div className="grid2">
          <label className="field">
            {t('Masuk ke akaun')}
            <AccountSelect value={account} onChange={setAccount} allowNone />
          </label>
          <label className="field">
            {t('Tarikh')}
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
        </div>
        <p className="small faint">{t('Rekod duit masuk akan ditambah dan bulan ni ditanda dah masuk.')}</p>
        <button type="submit" className="btn btn--primary btn--block" disabled={busy}>
          {t('Rekod duit masuk')}
        </button>
        <button type="button" className="btn btn--block" disabled={busy || !amount} onClick={wrap(() => g.markArrived(item, Number(amount)), onClose)}>
          {t('Dah masuk (rekod dah ada)')}
        </button>
      </form>
    </Sheet>
  )
}

function SavingPlanForm({ g, item, months, onClose }: { g: GoalsApi; item: SavingPlan | null; months: SavingMonth[]; onClose: () => void }) {
  const last = months.at(-1)
  const start = last ? shiftMonth(last.month, 1) : monthKeyNow()
  const [name, setName] = useState(item?.name ?? '')
  const [account, setAccount] = useState(item?.account_id ?? '')
  const [amount, setAmount] = useState('')
  const [from, setFrom] = useState(start)
  const [to, setTo] = useState(shiftMonth(start, item ? 0 : 11))
  const { busy, wrap } = useBusy()
  // Editing: months are only added when an amount is filled in.
  const add = amount ? monthsBetween(from, to) : []
  return (
    <Sheet title={item ? item.name : t('Jadual simpanan baru')} onClose={onClose}>
      <form className="stack" onSubmit={wrap(() => g.saveSavingPlan({ id: item?.id, name: name.trim(), account_id: account || null }, add, Number(amount)), onClose)}>
        <label className="field">
          {t('Nama')}
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="ASB" required />
        </label>
        <label className="field">
          {t('Simpan ke akaun (pilihan)')}
          <AccountSelect value={account} onChange={setAccount} allowNone />
        </label>
        {item ? <span className="muted small">{t('Tambah bulan (pilihan)')}</span> : null}
        <label className="field">
          {t('Amaun sebulan (RM)')}
          <input inputMode="decimal" type="number" step="0.01" min="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} required={!item} />
        </label>
        <div className="grid2">
          <label className="field">
            {t('Dari bulan')}
            <input type="month" value={from} onChange={(e) => setFrom(e.target.value)} required />
          </label>
          <label className="field">
            {t('Sampai bulan')}
            <input type="month" value={to} min={from} onChange={(e) => setTo(e.target.value)} required />
          </label>
        </div>
        <button type="submit" className="btn btn--primary btn--block" disabled={busy || (Boolean(amount) && !add.length)}>
          {t('Simpan')}
        </button>
        {item ? (
          <button
            type="button"
            className="btn btn--danger btn--block"
            disabled={busy}
            onClick={() => {
              if (window.confirm(t('Padam jadual {name} dan semua tick dia?', { name: item.name }))) void wrap(() => g.deleteSavingPlan(item.id), onClose)()
            }}
          >
            {t('Padam jadual')}
          </button>
        ) : null}
      </form>
    </Sheet>
  )
}

function SavingMonthSheet({ g, item, name, onClose }: { g: GoalsApi; item: SavingMonth; name: string; onClose: () => void }) {
  const [amount, setAmount] = useState(String(item.saved ?? item.target))
  const [target, setTarget] = useState(String(item.target))
  const [following, setFollowing] = useState(false)
  const { busy, wrap } = useBusy()
  return (
    <Sheet title={`${name} · ${monthLabel(item.month)}`} onClose={onClose}>
      <div className="stack">
        <form className="stack" onSubmit={wrap(() => g.tickSaving(item, Number(amount)), onClose)}>
          <label className="amount">
            <span>RM</span>
            <input inputMode="decimal" type="number" step="0.01" min="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} required />
          </label>
          <p className="small faint">{t('Ini cuma tanda. Baki akaun tak berubah; duit yang pindah dikira dari rekod transfer.')}</p>
          <button type="submit" className="btn btn--primary btn--block" disabled={busy}>
            {item.saved != null ? t('Kemas kini') : t('Tick, dah simpan')}
          </button>
          {item.saved != null ? (
            <button type="button" className="btn btn--block" disabled={busy} onClick={wrap(() => g.tickSaving(item, null), onClose)}>
              {t('Buang tick')}
            </button>
          ) : null}
        </form>
        <form className="card stack" onSubmit={wrap(() => g.setSavingTarget(item, Number(target), following), onClose)}>
          <label className="field">
            {t('Sasaran bulan ni (RM)')}
            <input inputMode="decimal" type="number" step="0.01" min="0.01" value={target} onChange={(e) => setTarget(e.target.value)} required />
          </label>
          <label className="check">
            <input type="checkbox" checked={following} onChange={(e) => setFollowing(e.target.checked)} />
            {t('Tukar untuk bulan-bulan selepas ni juga')}
          </label>
          <button type="submit" className="btn btn--block" disabled={busy}>
            {t('Tukar sasaran')}
          </button>
          <button type="button" className="btn btn--danger btn--block" disabled={busy} onClick={wrap(() => g.deleteSavingMonth(item.id), onClose)}>
            {t('Buang bulan ni dari jadual')}
          </button>
        </form>
      </div>
    </Sheet>
  )
}

function GoalForm({ g, item, saved, onClose }: { g: GoalsApi; item: Goal | null; saved: number; onClose: () => void }) {
  const [name, setName] = useState(item?.name ?? '')
  const [target, setTarget] = useState(item ? String(item.target) : '')
  const [deadline, setDeadline] = useState(item?.deadline ?? '')
  const [account, setAccount] = useState(item?.account_id ?? '')
  const [add, setAdd] = useState('')
  const { busy, wrap } = useBusy()
  return (
    <Sheet title={item ? item.name : t('Simpanan baru')} onClose={onClose}>
      <div className="stack">
        {item && !item.account_id ? (
          <form className="card stack" onSubmit={wrap(() => g.addGoalEntry(item.id, Number(add), ''), onClose)}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span className="muted">{t('Disimpan')}</span>
              <b>
                {money(saved)} / {money(item.target)}
              </b>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <input inputMode="decimal" type="number" step="0.01" placeholder={t('RM (negatif untuk keluarkan)')} value={add} onChange={(e) => setAdd(e.target.value)} style={{ flex: 1 }} required />
              <button type="submit" className="btn btn--primary" disabled={busy || !add}>
                {t('Tambah')}
              </button>
            </div>
          </form>
        ) : null}
        {item?.account_id ? (
          <div className="card stack" style={{ gap: 6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span className="muted">{t('Disimpan')}</span>
              <b>
                {money(saved)} / {money(item.target)}
              </b>
            </div>
            <p className="small faint">{t('Ikut baki akaun. Untuk tambah, rekod transfer ke akaun tu.')}</p>
          </div>
        ) : null}
        <form className="stack" onSubmit={wrap(() => g.saveGoal({ id: item?.id, name: name.trim(), target: Number(target), deadline: deadline || null, account_id: account || null }), onClose)}>
          <label className="field">
            {t('Nama')}
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Emergency Fund" required />
          </label>
          <div className="grid2">
            <label className="field">
              {t('Sasaran (RM)')}
              <input inputMode="decimal" type="number" step="0.01" min="1" value={target} onChange={(e) => setTarget(e.target.value)} required />
            </label>
            <label className="field">
              {t('Tarikh akhir (pilihan)')}
              <input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} />
            </label>
          </div>
          <label className="field">
            {t('Ikut baki akaun (pilihan)')}
            <AccountSelect value={account} onChange={setAccount} allowNone />
          </label>
          <button type="submit" className="btn btn--block" disabled={busy}>
            {t('Simpan')}
          </button>
          {item ? (
            <button type="button" className="btn btn--danger btn--block" onClick={wrap(() => g.saveGoal({ id: item.id, closed: true }), onClose)}>
              {t('Tutup simpanan ni')}
            </button>
          ) : null}
        </form>
      </div>
    </Sheet>
  )
}

function LoanForm({ g, item, onPay, onClose }: { g: GoalsApi; item: Loan | null; onPay: (l: Loan) => void; onClose: () => void }) {
  const [f, setF] = useState({
    name: item?.name ?? '',
    kind: item?.kind ?? 'bnpl',
    fixed: item ? item.tenure_months != null : true,
    monthly: item ? String(item.monthly_payment) : '',
    tenure: item?.tenure_months != null ? String(item.tenure_months) : '',
    paid: String(item?.paid_count ?? 0),
    balance: item?.running_balance != null ? String(item.running_balance) : '',
    due_day: String(item?.due_day ?? 1),
    first_due: item?.first_due ?? nowParts().date,
    account_id: item?.account_id ?? '',
    logo_url: item?.logo_url ?? null,
  })
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }))
  const { busy, wrap } = useBusy()
  const save = () =>
    g.saveLoan({
      logo_url: f.logo_url,
      id: item?.id,
      name: f.name.trim(),
      kind: f.kind as Loan['kind'],
      monthly_payment: Number(f.monthly) || 0,
      tenure_months: f.fixed ? Number(f.tenure) : null,
      paid_count: f.fixed ? Number(f.paid) : 0,
      running_balance: f.fixed ? null : Number(f.balance) || 0,
      due_day: Number(f.due_day) || null,
      first_due: f.fixed ? f.first_due : null,
      account_id: f.account_id || null,
    })
  return (
    <Sheet title={item ? item.name : t('Pinjaman baru')} onClose={onClose}>
      <form className="stack" onSubmit={wrap(save, onClose)}>
        {item ? (
          <div className="card stack" style={{ gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span className="muted">{t('Baki')}</span>
              <b>{money(loanOwed(item))}</b>
            </div>
            <button type="button" className="btn btn--primary btn--block" onClick={() => onPay(item)}>
              {t('Bayar ansuran')}
            </button>
          </div>
        ) : null}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <label className="logo-pick" style={f.logo_url ? { backgroundImage: `url(${f.logo_url})` } : undefined}>
            {!f.logo_url ? <Icon name="camera" size={20} /> : null}
            <input
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) void shrink(file, 256, 0.85).then((b64) => set('logo_url', `data:image/jpeg;base64,${b64}`))
              }}
            />
          </label>
          <span className="small muted" style={{ flex: 1 }}>
            {f.logo_url ? t('Tekan gambar untuk tukar.') : t('Tambah logo (contoh SPayLater, Perodua, MARA).')}
            {f.logo_url ? (
              <button type="button" className="link small" style={{ display: 'block', marginTop: 4 }} onClick={() => set('logo_url', null)}>
                {t('Buang gambar')}
              </button>
            ) : null}
          </span>
        </div>
        <label className="field">
          {t('Nama')}
          <input value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="SPayLater" required />
        </label>
        <div className="seg">
          <button type="button" className={f.fixed ? 'on' : ''} onClick={() => set('fixed', true)}>
            {t('Ansuran tetap')}
          </button>
          <button type="button" className={!f.fixed ? 'on' : ''} onClick={() => set('fixed', false)}>
            {t('Baki berjalan')}
          </button>
        </div>
        {f.fixed ? (
          <>
            <div className="grid2">
              <label className="field">
                {t('Bayaran sebulan')}
                <input inputMode="decimal" type="number" step="0.01" min="0" value={f.monthly} onChange={(e) => set('monthly', e.target.value)} required />
              </label>
              <label className="field">
                {t('Tempoh (bulan)')}
                <input type="number" min="1" value={f.tenure} onChange={(e) => set('tenure', e.target.value)} required />
              </label>
            </div>
            <div className="grid2">
              <label className="field">
                {t('Dah bayar (kali)')}
                <input type="number" min="0" value={f.paid} onChange={(e) => set('paid', e.target.value)} />
              </label>
              <label className="field">
                {t('Due pertama')}
                <input type="date" value={f.first_due} onChange={(e) => set('first_due', e.target.value)} />
              </label>
            </div>
          </>
        ) : (
          <div className="grid2">
            <label className="field">
              {t('Baki sekarang')}
              <input inputMode="decimal" type="number" step="0.01" min="0" value={f.balance} onChange={(e) => set('balance', e.target.value)} required />
            </label>
            <label className="field">
              {t('Bayaran sebulan')}
              <input inputMode="decimal" type="number" step="0.01" min="0" value={f.monthly} onChange={(e) => set('monthly', e.target.value)} />
            </label>
          </div>
        )}
        <div className="grid2">
          <label className="field">
            {t('Hari due')}
            <input type="number" min="1" max="31" value={f.due_day} onChange={(e) => set('due_day', e.target.value)} />
          </label>
          <label className="field">
            {t('Akaun')}
            <AccountSelect value={f.account_id} onChange={(v) => set('account_id', v)} allowNone />
          </label>
        </div>
        <button type="submit" className="btn btn--block" disabled={busy}>
          {t('Simpan')}
        </button>
        {item ? (
          <button type="button" className="btn btn--danger btn--block" onClick={wrap(() => g.saveLoan({ id: item.id, closed: true }), onClose)}>
            {t('Tandakan selesai')}
          </button>
        ) : null}
      </form>
    </Sheet>
  )
}

function PayLoanSheet({ g, loan, onClose }: { g: GoalsApi; loan: Loan; onClose: () => void }) {
  const [amount, setAmount] = useState(loan.monthly_payment ? String(loan.monthly_payment) : '')
  const [account, setAccount] = useState(loan.account_id ?? '')
  const [date, setDate] = useState(nowParts().date)
  const { busy, wrap } = useBusy()
  return (
    <Sheet title={t('Bayar {name}', { name: loan.name })} onClose={onClose}>
      <form className="stack" onSubmit={wrap(() => g.payLoan(loan, Number(amount), account || null, date), onClose)}>
        <label className="amount">
          <span>RM</span>
          <input inputMode="decimal" type="number" step="0.01" min="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} required autoFocus />
        </label>
        <div className="grid2">
          <label className="field">
            {t('Dari akaun')}
            <AccountSelect value={account} onChange={setAccount} allowNone />
          </label>
          <label className="field">
            {t('Tarikh')}
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
        </div>
        <p className="small faint">
          {loan.tenure_months != null ? t('Satu ansuran ditanda dibayar, dan rekod belanja ditambah.') : t('Baki pinjaman dikurangkan, dan rekod belanja ditambah.')}
        </p>
        <button type="submit" className="btn btn--primary btn--block" disabled={busy}>
          {t('Bayar')}
        </button>
      </form>
    </Sheet>
  )
}

function IouForm({ g, person, onClose }: { g: GoalsApi; person?: Person; onClose: () => void }) {
  const [name, setName] = useState(person?.name ?? '')
  const [direction, setDirection] = useState<Iou['direction']>('owed_to_me')
  const [amount, setAmount] = useState('')
  const [desc, setDesc] = useState('')
  const [account, setAccount] = useState('')
  const { busy, wrap } = useBusy()
  return (
    <Sheet title={t('Rekod hutang')} onClose={onClose}>
      <form className="stack" onSubmit={wrap(() => g.addIou(name, direction, Number(amount), desc.trim(), account || null), onClose)}>
        <div className="seg">
          <button type="button" className={direction === 'owed_to_me' ? 'on' : ''} onClick={() => setDirection('owed_to_me')}>
            {t('Dia hutang aku')}
          </button>
          <button type="button" className={direction === 'i_owe' ? 'on' : ''} onClick={() => setDirection('i_owe')}>
            {t('Aku hutang dia')}
          </button>
        </div>
        <label className="field">
          {t('Nama orang')}
          <input value={name} onChange={(e) => setName(e.target.value)} list="iou-people" required />
          <datalist id="iou-people">
            {g.people.map((p) => (
              <option key={p.id} value={p.name} />
            ))}
          </datalist>
        </label>
        <label className="amount">
          <span>RM</span>
          <input inputMode="decimal" type="number" step="0.01" min="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} required />
        </label>
        <label className="field">
          {t('Keterangan')}
          <input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder={t('Contoh: pinjam untuk makan')} />
        </label>
        <label className="field">
          {t('Duit bergerak dari / ke akaun')}
          <AccountSelect value={account} onChange={setAccount} allowNone />
        </label>
        <p className="small faint">{t('Kalau pilih akaun, baki akaun berubah tapi tak dikira dalam laporan belanja.')}</p>
        <button type="submit" className="btn btn--primary btn--block" disabled={busy}>
          {t('Simpan')}
        </button>
      </form>
    </Sheet>
  )
}

function PersonSheet({ g, person, onAdd, onClose }: { g: GoalsApi; person: Person; onAdd: () => void; onClose: () => void }) {
  const open = g.ious.filter((r) => r.person_id === person.id && r.amount_left > 0)
  const owesMe = round2(open.filter((r) => r.direction === 'owed_to_me').reduce((s, r) => s + r.amount_left, 0))
  const iOwe = round2(open.filter((r) => r.direction === 'i_owe').reduce((s, r) => s + r.amount_left, 0))
  const [direction, setDirection] = useState<Iou['direction']>(owesMe ? 'owed_to_me' : 'i_owe')
  const [amount, setAmount] = useState(String(owesMe || iOwe || ''))
  const [account, setAccount] = useState('')
  const { busy, wrap } = useBusy()
  return (
    <Sheet title={person.name} onClose={onClose}>
      <div className="stack">
        <div className="card card--flush">
          {open.map((r) => (
            <div key={r.id} className="row">
              <span className="row__main">
                <span className="row__title" style={{ display: 'block' }}>
                  {r.description || (r.direction === 'owed_to_me' ? t('Dia hutang aku') : t('Aku hutang dia'))}
                </span>
                <span className="row__meta" style={{ display: 'block' }}>
                  {fmtDay(r.occurred_on)} · {r.direction === 'owed_to_me' ? t('hutang kau') : t('kau hutang')}
                  {r.amount_left < r.amount ? ` · ${t('asal {a}', { a: money(r.amount) })}` : ''}
                </span>
              </span>
              <span className="row__right" style={{ color: r.direction === 'owed_to_me' ? 'var(--green)' : undefined }}>
                {money(r.amount_left)}
              </span>
            </div>
          ))}
        </div>

        <form className="stack" onSubmit={wrap(() => g.settleIou(person, direction, Number(amount), account || null), onClose)}>
          <span className="section-title">{t('Selesaikan')}</span>
          {owesMe && iOwe ? (
            <div className="seg">
              <button type="button" className={direction === 'owed_to_me' ? 'on' : ''} onClick={() => setDirection('owed_to_me')}>
                {t('Dia bayar aku')}
              </button>
              <button type="button" className={direction === 'i_owe' ? 'on' : ''} onClick={() => setDirection('i_owe')}>
                {t('Aku bayar dia')}
              </button>
            </div>
          ) : null}
          <label className="amount">
            <span>RM</span>
            <input inputMode="decimal" type="number" step="0.01" min="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} required />
          </label>
          <label className="field">
            {t('Akaun')}
            <AccountSelect value={account} onChange={setAccount} allowNone />
          </label>
          <button type="submit" className="btn btn--primary btn--block" disabled={busy}>
            {direction === 'owed_to_me' ? t('Rekod bayaran dari {name}', { name: person.name }) : t('Rekod bayaran ke {name}', { name: person.name })}
          </button>
          <button type="button" className="btn btn--block" onClick={onAdd}>
            {t('+ Rekod hutang baru')}
          </button>
        </form>
      </div>
    </Sheet>
  )
}
