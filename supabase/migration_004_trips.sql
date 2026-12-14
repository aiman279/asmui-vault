-- Migration 004: Travel / trip. Jalankan SELEPAS migration_003_recurring.sql.
-- Satu trip ada tarikh, bajet (RM) dan mata wang tempatan. Rekod belanja boleh dikaitkan dengan trip (transactions.trip_id).

create table if not exists public.trips (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name        text not null,
  destination text not null default '',
  start_date  date not null,
  end_date    date not null,
  budget      numeric(12, 2),            -- bajet dalam RM (pilihan)
  currency    text not null default 'MYR',
  rate        numeric(12, 6),            -- RM untuk 1 unit mata wang trip, contoh 1 CNY = 0.62
  note        text not null default '',
  archived    boolean not null default false,
  created_at  timestamptz not null default now(),
  check (end_date >= start_date)
);

alter table public.trips enable row level security;
drop policy if exists own_rows on public.trips;
create policy own_rows on public.trips for all using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.trips to authenticated;
grant all on public.trips to service_role;

alter table public.transactions add column if not exists trip_id uuid references public.trips(id) on delete set null;
alter table public.transactions add column if not exists original_currency text;
alter table public.transactions add column if not exists original_amount numeric(14, 2);
create index if not exists transactions_trip_idx on public.transactions (trip_id);

-- Trip Yunnan (19–25 Jan 2027), mata wang CNY. Isi kadar & bajet dalam app.
insert into public.trips (user_id, name, destination, start_date, end_date, currency, note)
select a.user_id, 'Yunnan', 'Kunming · Dali · Lijiang · Shangri-La, China', '2027-01-19', '2027-01-25', 'CNY', 'Dengan Awfa & Aliah (kongsi kos)'
from public.accounts a
where not exists (select 1 from public.trips t where t.user_id = a.user_id and t.name = 'Yunnan')
limit 1;

-- Kaitkan belanja Travel sedia ada (Trip.com, tiket keretapi) dan bayaran balik Awfa dengan trip Yunnan.
update public.transactions tx
set trip_id = t.id
from public.trips t
where t.user_id = tx.user_id and t.name = 'Yunnan'
  and tx.trip_id is null
  and tx.occurred_at >= '2026-10-01'
  and (tx.category_id = 'travel' or tx.note ilike '%yunnan%');

-- Flight AirAsia (25 Okt 2026) dibayar sebelum data diimport, jadi tiada akaun: tak ubah baki mana-mana akaun.
insert into public.transactions (user_id, type, amount, account_id, category_id, note, occurred_at, source, trip_id)
select t.user_id, 'expense', 957.79, null, 'travel',
       'Flight AirAsia KUL-KMG-KUL 19-25 Jan + bahagian luggage (bayar balik Awfa)',
       '2026-10-25T12:00:00+08:00', 'import', t.id
from public.trips t
where t.name = 'Yunnan'
  and not exists (select 1 from public.transactions x where x.trip_id = t.id and x.amount = 957.79);
