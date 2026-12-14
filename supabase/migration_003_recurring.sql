-- Migration 003: rekod berulang (contoh caruman KWSP bulanan). Jalankan SELEPAS migration_002_kwsp.sql.

create table if not exists public.recurring (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name            text not null,
  type            text not null check (type in ('income', 'expense')),
  amount          numeric(12, 2) not null check (amount > 0),
  account_id      uuid not null references public.accounts(id) on delete cascade,
  category_id     text not null,
  subcategory_id  text,
  note            text not null default '',
  day_of_month    int not null default 1 check (day_of_month between 1 and 28),
  active          boolean not null default true,
  last_run_month  text,            -- 'YYYY-MM' bulan terakhir dah direkod
  created_at      timestamptz not null default now()
);

alter table public.recurring enable row level security;
drop policy if exists own_rows on public.recurring;
create policy own_rows on public.recurring for all using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.recurring to authenticated;
grant all on public.recurring to service_role;

-- Caruman KWSP: pekerja 513 + majikan 606 = 1,119 (slip gaji Okt 2026), setiap 1hb.
-- last_run_month = 2026-12 supaya run pertama 1 Jan 2027 (baki 9,029.30 dah termasuk caruman sebelum ni).
insert into public.recurring (user_id, name, type, amount, account_id, category_id, note, day_of_month, last_run_month)
select a.user_id, 'Caruman KWSP', 'income', 1119, a.id, 'caruman_kwsp',
       'Caruman KWSP bulanan (pekerja 513 + majikan 606)', 1, '2026-12'
from public.accounts a
where a.name = 'KWSP'
  and not exists (select 1 from public.recurring r where r.name = 'Caruman KWSP')
limit 1;

select name, amount, day_of_month, last_run_month from public.recurring;

-- Logo akaun (pilihan): URL atau path gambar, contoh /logos/cimb.png
alter table public.accounts add column if not exists logo_url text;
drop view if exists public.account_balances;
create view public.account_balances
with (security_invoker = true) as
select
  a.id, a.user_id, a.name, a.type, a.sort, a.archived, a.in_total, a.logo_url,
  a.opening_balance
    + coalesce((select sum(case when t.type = 'income' then t.amount else -t.amount end)
                from public.transactions t where t.account_id = a.id), 0)
    + coalesce((select sum(x.amount) from public.transfers x where x.to_account_id = a.id), 0)
    - coalesce((select sum(x.amount) from public.transfers x where x.from_account_id = a.id), 0)
    as balance
from public.accounts a;
grant select on public.account_balances to authenticated;
