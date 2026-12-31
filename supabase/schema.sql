-- A.FLOW ledger schema (Supabase / Postgres)
-- Jalankan sekali dalam Supabase → SQL Editor. Selamat dijalankan semula (guna "if not exists").

create extension if not exists pgcrypto;

-- ───────────────────────── Akaun ─────────────────────────
create table if not exists public.accounts (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name             text not null,
  type             text not null default 'bank' check (type in ('bank', 'ewallet', 'cash', 'credit')),
  opening_balance  numeric(12, 2) not null default 0,
  -- Nama app notification yang dipetakan ke akaun ni (contoh: {"TNG eWallet"}, {"MAE","Maybank"})
  notify_apps      text[] not null default '{}',
  sort             int not null default 0,
  archived         boolean not null default false,
  created_at       timestamptz not null default now()
);

-- ───────────────────────── Kategori ─────────────────────────
create table if not exists public.categories (
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id         text not null,
  name       text not null,
  kind       text not null check (kind in ('income', 'expense', 'both')),
  parent_id  text,              -- null = kategori utama; ada nilai = subkategori
  sort       int not null default 0,
  primary key (user_id, id)
);

-- ───────────────────────── Transaksi (income / expense) ─────────────────────────
create table if not exists public.transactions (
  id                    uuid primary key default gen_random_uuid(),
  user_id               uuid not null default auth.uid() references auth.users(id) on delete cascade,
  type                  text not null check (type in ('income', 'expense')),
  amount                numeric(12, 2) not null check (amount > 0),
  account_id            uuid references public.accounts(id) on delete set null,
  category_id           text not null default 'other',
  subcategory_id        text,
  note                  text not null default '',
  counterparty          text,
  occurred_at           timestamptz not null default now(),
  exclude_from_reports  boolean not null default false,
  source                text not null default 'manual' check (source in ('manual', 'auto', 'import', 'ai')),
  raw                   text,
  created_at            timestamptz not null default now()
);
create index if not exists transactions_user_time on public.transactions (user_id, occurred_at desc);

-- ───────────────────────── Transfer antara akaun sendiri ─────────────────────────
create table if not exists public.transfers (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null default auth.uid() references auth.users(id) on delete cascade,
  from_account_id  uuid not null references public.accounts(id) on delete cascade,
  to_account_id    uuid not null references public.accounts(id) on delete cascade,
  amount           numeric(12, 2) not null check (amount > 0),
  occurred_at      timestamptz not null default now(),
  note             text not null default '',
  source           text not null default 'manual' check (source in ('manual', 'auto', 'import', 'ai')),
  created_at       timestamptz not null default now(),
  check (from_account_id <> to_account_id)
);
create index if not exists transfers_user_time on public.transfers (user_id, occurred_at desc);

-- ───────────────────────── Peraturan auto ─────────────────────────
-- Dipadankan ikut priority (kecil dulu). pattern = regex (case-insensitive) pada tajuk + isi notification.
create table if not exists public.rules (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null default auth.uid() references auth.users(id) on delete cascade,
  priority        int not null default 100,
  name            text not null default '',
  app             text,          -- null = semua app
  direction       text check (direction in ('income', 'expense')),
  pattern         text,          -- null = padan semua
  action          text not null default 'categorize' check (action in ('categorize', 'skip')),
  category_id     text,
  subcategory_id  text,
  enabled         boolean not null default true,
  created_at      timestamptz not null default now()
);

-- ───────────────────────── Log notification masuk ─────────────────────────
create table if not exists public.ingest_log (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users(id) on delete cascade,
  received_at     timestamptz not null default now(),
  app             text,
  title           text,
  body            text,
  status          text not null check (status in ('saved', 'transfer', 'review', 'skipped', 'duplicate', 'error')),
  reason          text,
  parsed          jsonb,
  transaction_id  uuid references public.transactions(id) on delete set null,
  transfer_id     uuid references public.transfers(id) on delete set null,
  resolved        boolean not null default false
);
create index if not exists ingest_log_user_time on public.ingest_log (user_id, received_at desc);

-- ───────────────────────── Baki akaun ─────────────────────────
create or replace view public.account_balances
with (security_invoker = true) as
select
  a.id,
  a.user_id,
  a.name,
  a.type,
  a.sort,
  a.archived,
  a.opening_balance
    + coalesce((select sum(case when t.type = 'income' then t.amount else -t.amount end)
                from public.transactions t where t.account_id = a.id), 0)
    + coalesce((select sum(x.amount) from public.transfers x where x.to_account_id = a.id), 0)
    - coalesce((select sum(x.amount) from public.transfers x where x.from_account_id = a.id), 0)
    as balance
from public.accounts a;

-- ───────────────────────── Grants (projek Supabase baru tak beri akses automatik) ─────────────────────────
grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant all on all tables in schema public to service_role;
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public grant all on tables to service_role;

-- ───────────────────────── Row Level Security ─────────────────────────
alter table public.accounts     enable row level security;
alter table public.categories   enable row level security;
alter table public.transactions enable row level security;
alter table public.transfers    enable row level security;
alter table public.rules        enable row level security;
alter table public.ingest_log   enable row level security;

do $$
declare t text;
begin
  foreach t in array array['accounts','categories','transactions','transfers','rules','ingest_log'] loop
    execute format('drop policy if exists own_rows on public.%I', t);
    execute format(
      'create policy own_rows on public.%I for all using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
  end loop;
end $$;

-- ───────────────────────── Kategori & peraturan lalai ─────────────────────────
-- Panggil sekali selepas daftar akaun login: select public.seed_defaults('<user-id>');
create or replace function public.seed_defaults(uid uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into categories (user_id, id, name, kind, parent_id, sort) values
    (uid, 'food', 'Makan & Minum', 'expense', null, 1),
    (uid, 'groceries', 'Groceries', 'expense', null, 2),
    (uid, 'transport', 'Transport', 'expense', null, 3),
    (uid, 'fuel', 'Minyak', 'expense', 'transport', 1),
    (uid, 'toll', 'Tol', 'expense', 'transport', 2),
    (uid, 'parking', 'Parking', 'expense', 'transport', 3),
    (uid, 'maintenance', 'Servis kereta', 'expense', 'transport', 4),
    (uid, 'road_tax', 'Cukai jalan', 'expense', 'transport', 5),
    (uid, 'insurance', 'Insurans', 'expense', 'transport', 6),
    (uid, 'shopping', 'Shopping', 'expense', null, 4),
    (uid, 'bills', 'Bil & Utiliti', 'expense', null, 5),
    (uid, 'rent', 'Sewa', 'expense', null, 6),
    (uid, 'bnpl', 'Pinjaman & BNPL', 'expense', null, 7),
    (uid, 'subscription', 'Langganan', 'expense', null, 8),
    (uid, 'health', 'Kesihatan', 'expense', null, 9),
    (uid, 'entertainment', 'Hiburan', 'expense', null, 10),
    (uid, 'education', 'Pendidikan', 'expense', null, 11),
    (uid, 'gift', 'Sedekah & Hadiah', 'expense', null, 12),
    (uid, 'travel', 'Travel', 'expense', null, 13),
    (uid, 'travel_flight', 'Tiket flight', 'expense', 'travel', 131),
    (uid, 'travel_hotel', 'Hotel', 'expense', 'travel', 132),
    (uid, 'travel_transport', 'Train & pengangkutan', 'expense', 'travel', 133),
    (uid, 'travel_activity', 'Aktiviti & tiket masuk', 'expense', 'travel', 134),
    (uid, 'salary', 'Gaji', 'income', null, 20),
    (uid, 'bolt', 'Bolt', 'income', null, 21),
    (uid, 'grab', 'Grab', 'income', null, 22),
    (uid, 'freelance', 'Freelance', 'income', null, 23),
    (uid, 'investment', 'Pelaburan', 'income', null, 24),
    (uid, 'dividend', 'Dividen', 'income', 'investment', 1),
    (uid, 'returns', 'Pulangan', 'income', 'investment', 2),
    (uid, 'interest', 'Faedah / Untung', 'income', 'investment', 3),
    (uid, 'caruman_kwsp', 'Caruman KWSP', 'income', null, 25),
    (uid, 'other', 'Lain-lain', 'both', null, 99)
  on conflict do nothing;

  if not exists (select 1 from rules where user_id = uid) then
    insert into rules (user_id, priority, name, app, direction, pattern, action, category_id, subcategory_id) values
      (uid, 10, 'GO+ (bukan transaksi sebenar)', null, null, 'daily earnings|quick cash.?in|auto cash.?in|cash out to ewallet', 'skip', null, null),
      (uid, 11, 'OTP / promo', null, null, '\bOTP\b|TAC|promo|cashback offer|voucher', 'skip', null, null),
      (uid, 20, 'Cash out Grab (MyTeksi)', null, 'income', 'MYTEKSI|GRAB', 'categorize', 'grab', null),
      (uid, 21, 'Payout Bolt', null, 'income', 'BOLT', 'categorize', 'bolt', null),
      (uid, 30, 'Minyak', null, 'expense', 'PETRON|PETRONAS|SHELL|CALTEX|BHP|BH PETROL|SETEL|RON9', 'categorize', 'transport', 'fuel'),
      (uid, 31, 'Tol / reload kad TNG', null, 'expense', 'TOUCH ''?N ?GO CARD|RELOAD|TOLL|PLUS|SMART TAG|RFID', 'categorize', 'transport', 'toll'),
      (uid, 32, 'Parking', null, 'expense', 'PARKING|PARKIR', 'categorize', 'transport', 'parking'),
      (uid, 40, 'Trip.com', null, 'expense', 'TRIP\.?COM|TRIP_COM|AIRASIA|AGODA|BOOKING\.COM', 'categorize', 'travel', null),
      (uid, 41, 'Langganan', null, 'expense', 'APPLE\.COM|APPLE MUSIC|NETFLIX|SPOTIFY|YOUTUBE|CLAUDE|ANTHROPIC|ICLOUD', 'categorize', 'subscription', null),
      (uid, 42, 'Groceries', null, 'expense', 'LOTUS|MYDIN|AEON BIG|JAYA GROCER|99 SPEEDMART|KK MART|FAMILYMART|7-ELEVEN|QL MAXINCOME|ECONSAVE', 'categorize', 'groceries', null),
      (uid, 43, 'Makan', null, 'expense', 'NASI|KANDAR|MCDONALD|KFC|TEALIVE|ZUS|STARBUCKS|RESTORAN|KEDAI MAKAN|MAMAK|GRABFOOD|FOODPANDA', 'categorize', 'food', null),
      (uid, 44, 'Sedekah', null, 'expense', 'MASJID|SURAU|TABUNG|SEDEKAH', 'categorize', 'gift', null),
      (uid, 50, 'Semua income TNG = Bolt', 'TNG eWallet', 'income', null, 'categorize', 'bolt', null);
  end if;
end $$;
