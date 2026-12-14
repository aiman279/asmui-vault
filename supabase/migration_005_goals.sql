-- Migration 005: Goals — budget bulanan, bil & langganan, simpanan, pinjaman & BNPL, siapa hutang siapa.
-- Juga: gambar cover trip. Jalankan SELEPAS migration_004_trips.sql. Selamat dijalankan dua kali.

alter table public.trips add column if not exists cover_url text;

-- ───────────── Budget bulanan (ikut kategori) ─────────────
create table if not exists public.budgets (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name         text not null,
  category_id  text not null,           -- kategori atau subkategori
  amount       numeric(12, 2) not null check (amount > 0),
  created_at   timestamptz not null default now()
);

-- ───────────── Simpanan (savings goals) ─────────────
create table if not exists public.goals (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name        text not null,
  target      numeric(12, 2) not null check (target > 0),
  deadline    date,
  note        text not null default '',
  closed      boolean not null default false,
  created_at  timestamptz not null default now()
);
create table if not exists public.goal_entries (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  goal_id      uuid not null references public.goals(id) on delete cascade,
  amount       numeric(12, 2) not null,  -- negatif = keluarkan
  occurred_at  timestamptz not null default now(),
  note         text not null default ''
);

-- ───────────── Pinjaman & BNPL ─────────────
create table if not exists public.loans (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name             text not null,
  kind             text not null default 'bnpl' check (kind in ('loan', 'bnpl')),
  monthly_payment  numeric(12, 2) not null default 0,
  tenure_months    int,                  -- null = baki berjalan (contoh MARA)
  paid_count       int not null default 0,
  running_balance  numeric(14, 2),       -- untuk pinjaman tanpa tempoh tetap
  due_day          int check (due_day between 1 and 31),
  first_due        date,
  account_id       uuid references public.accounts(id) on delete set null,
  note             text not null default '',
  closed           boolean not null default false,
  created_at       timestamptz not null default now()
);
create table if not exists public.loan_payments (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null default auth.uid() references auth.users(id) on delete cascade,
  loan_id         uuid not null references public.loans(id) on delete cascade,
  amount          numeric(12, 2) not null check (amount > 0),
  month           text not null,         -- 'YYYY-MM'
  occurred_at     timestamptz not null default now(),
  transaction_id  uuid references public.transactions(id) on delete set null
);

-- ───────────── Bil & langganan ─────────────
create table if not exists public.bills (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name         text not null,
  kind         text not null default 'bill' check (kind in ('bill', 'subscription')),
  amount       numeric(12, 2),           -- null = amaun berubah
  cycle        text not null default 'monthly' check (cycle in ('monthly', 'yearly')),
  due_day      int not null default 1 check (due_day between 1 and 31),
  due_month    int check (due_month between 1 and 12),   -- untuk yearly
  category_id  text not null default 'bills',
  account_id   uuid references public.accounts(id) on delete set null,
  active       boolean not null default true,
  created_at   timestamptz not null default now()
);
create table if not exists public.bill_payments (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null default auth.uid() references auth.users(id) on delete cascade,
  bill_id         uuid not null references public.bills(id) on delete cascade,
  month           text not null,         -- 'YYYY-MM'
  amount          numeric(12, 2) not null,
  occurred_at     timestamptz not null default now(),
  transaction_id  uuid references public.transactions(id) on delete set null
);

-- ───────────── Siapa hutang siapa ─────────────
create table if not exists public.people (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name        text not null,
  created_at  timestamptz not null default now()
);
create table if not exists public.ious (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  person_id    uuid not null references public.people(id) on delete cascade,
  direction    text not null check (direction in ('owed_to_me', 'i_owe')),
  amount       numeric(12, 2) not null check (amount > 0),
  amount_left  numeric(12, 2) not null check (amount_left >= 0),
  description  text not null default '',
  occurred_on  date not null default current_date,
  due_on       date,
  created_at   timestamptz not null default now()
);

-- ───────────── RLS & grants ─────────────
do $$
declare t text;
begin
  foreach t in array array['budgets','goals','goal_entries','loans','loan_payments','bills','bill_payments','people','ious'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists own_rows on public.%I', t);
    execute format('create policy own_rows on public.%I for all using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;
grant select on public.account_balances to service_role;

-- ───────────── Data dari Belanje (14 Dis 2026) ─────────────
do $$
declare
  uid uuid := (select user_id from public.accounts limit 1);
  cimb uuid := '8c224c67-5a15-4107-af9b-60cf5ae0b1ec';
  aeon uuid := '50f0abda-3fd2-4b3c-b0e7-03631fd16a1d';
  mbb  uuid := 'ebf44cbb-99e6-4aa3-b099-3c539b0a9e7b';
  g uuid; b uuid; p uuid;
begin
  if uid is null or exists (select 1 from public.loans where user_id = uid) then return; end if;

  insert into public.budgets (user_id, name, category_id, amount) values (uid, 'Groceries', 'groceries', 200);

  insert into public.goals (user_id, name, target) values (uid, 'Emergency Fund', 10000) returning id into g;
  insert into public.goal_entries (user_id, goal_id, amount, occurred_at, note) values (uid, g, 50, '2026-12-10 12:00+08', 'Dari Belanje');

  insert into public.loans (user_id, name, kind, monthly_payment, tenure_months, paid_count, running_balance, due_day, first_due, account_id, note) values
    (uid, 'MARA', 'loan', 0, null, 0, 139900, 1, null, cimb, 'Pinjaman pendidikan'),
    (uid, 'Loan kereta', 'bnpl', 410, 18, 0, null, 1, '2027-01-01', null, ''),
    (uid, 'SPayLater', 'bnpl', 455.07, 6, 1, null, 23, '2026-11-23', aeon, '');

  insert into public.bills (user_id, name, kind, amount, due_day, category_id, account_id) values
    (uid, 'Parents', 'bill', 650, 1, 'other', aeon),
    (uid, 'Rent studio', 'bill', 550, 1, 'rent', aeon),
    (uid, 'Progress interest', 'bill', null, 1, 'bnpl', mbb),
    (uid, 'CelcomDigi', 'bill', 50, 15, 'bills', cimb),
    (uid, 'Netflix', 'subscription', 55.90, 15, 'subscription', cimb);
  -- Bil Dis 2026 yang dah dibayar (rekod transaksinya dah ada dari import Belanje).
  insert into public.bill_payments (user_id, bill_id, month, amount, occurred_at)
  select uid, id, '2026-12', case name when 'Parents' then 650 when 'Rent studio' then 550 else 683.94 end, '2026-12-01 12:00+08'
  from public.bills where user_id = uid and name in ('Parents', 'Rent studio', 'Progress interest');
  insert into public.loan_payments (user_id, loan_id, amount, month, occurred_at)
  select uid, id, 100, '2026-12', '2026-12-01 12:00+08' from public.loans where user_id = uid and name = 'MARA';

  insert into public.people (user_id, name) values (uid, 'Maxis') returning id into p;
  insert into public.ious (user_id, person_id, direction, amount, amount_left, description, occurred_on) values (uid, p, 'i_owe', 500, 500, 'Bil Maxis tertunggak sejak 2024 (bayar sekali gus)', '2026-12-10');
  insert into public.people (user_id, name) values (uid, 'Izzul') returning id into p;
  insert into public.ious (user_id, person_id, direction, amount, amount_left, description, occurred_on) values (uid, p, 'i_owe', 200, 200, 'Hutang Izzul', '2026-12-10');
  insert into public.people (user_id, name) values (uid, 'Hifzan') returning id into p;
  insert into public.ious (user_id, person_id, direction, amount, amount_left, description, occurred_on) values (uid, p, 'owed_to_me', 150, 150, 'Pinjam RM150 (akan ditolak dari bayaran SPayLater)', '2026-12-11');
end $$;
