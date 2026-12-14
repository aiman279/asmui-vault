-- Migration 008: cara bayar untuk setiap rekod, dan gambar resit. Jalankan SEBELUM deploy versi ni
-- (auto-log dan borang rekod akan hantar payment_method).

alter table public.transactions add column if not exists payment_method text
  check (payment_method in ('cash', 'qr', 'card', 'transfer'));

-- Gambar resit disimpan berasingan supaya senarai rekod kekal ringan.
create table if not exists public.receipts (
  transaction_id  uuid primary key references public.transactions(id) on delete cascade,
  user_id         uuid not null default auth.uid() references auth.users(id) on delete cascade,
  image           text not null,      -- data URL JPEG (~100 KB)
  created_at      timestamptz not null default now()
);
alter table public.receipts enable row level security;
drop policy if exists own_rows on public.receipts;
create policy own_rows on public.receipts for all using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.receipts to authenticated;
grant all on public.receipts to service_role;

-- Rekod lama dari akaun tunai = tunai.
update public.transactions t set payment_method = 'cash'
from public.accounts a
where a.id = t.account_id and a.type = 'cash' and t.payment_method is null;
