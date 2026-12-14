-- Migration 006: simpanan boleh ikut baki akaun; gambar untuk pinjaman. Jalankan SELEPAS migration_005_goals.sql.

alter table public.goals add column if not exists account_id uuid references public.accounts(id) on delete set null;
alter table public.loans add column if not exists logo_url text;

-- Emergency Fund = duit dalam ASB: ikut baki akaun myASNB, buang rekod manual supaya tak dikira dua kali.
do $$
declare acc uuid; g uuid;
begin
  select id into acc from public.accounts where name ilike 'myASNB%' limit 1;
  select id into g from public.goals where name = 'Emergency Fund' limit 1;
  if acc is null or g is null then return; end if;
  update public.goals set account_id = acc where id = g and account_id is null;
  delete from public.goal_entries where goal_id = g;
  -- Simpanan kecemasan bukan duit belanja harian: tak dikira dalam "Jumlah baki" (macam KWSP).
  update public.accounts set in_total = false where id = acc;
end $$;
