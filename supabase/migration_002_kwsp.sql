-- Migration 002: akaun simpanan/pelaburan (KWSP) yang tak dikira dalam "Jumlah baki"
-- Jalankan sekali dalam Supabase → SQL Editor.

alter table public.accounts drop constraint if exists accounts_type_check;
alter table public.accounts
  add constraint accounts_type_check check (type in ('bank', 'ewallet', 'cash', 'credit', 'investment'));

alter table public.accounts add column if not exists in_total boolean not null default true;
alter table public.accounts add column if not exists note text not null default '';

drop view if exists public.account_balances;
create view public.account_balances
with (security_invoker = true) as
select
  a.id,
  a.user_id,
  a.name,
  a.type,
  a.sort,
  a.archived,
  a.in_total,
  a.opening_balance
    + coalesce((select sum(case when t.type = 'income' then t.amount else -t.amount end)
                from public.transactions t where t.account_id = a.id), 0)
    + coalesce((select sum(x.amount) from public.transfers x where x.to_account_id = a.id), 0)
    - coalesce((select sum(x.amount) from public.transfers x where x.from_account_id = a.id), 0)
    as balance
from public.accounts a;

grant select on public.account_balances to authenticated;

-- Akaun KWSP (baki 9 Dis 2026: Persaraan 7,337.25 · Sejahtera 1,467.45 · Fleksibel 224.60)
insert into public.accounts (user_id, name, type, opening_balance, in_total, sort, note)
select id, 'KWSP', 'investment', 9029.30, false, 10,
       'Persaraan 7,337.25 · Sejahtera 1,467.45 · Fleksibel 224.60 (9 Dis 2026)'
from auth.users
where not exists (select 1 from public.accounts where name = 'KWSP')
order by created_at
limit 1;

select name, type, in_total, balance from public.account_balances order by sort;
