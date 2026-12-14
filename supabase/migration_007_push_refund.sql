-- Migration 007: peringatan bil (push notification) dan refund. Jalankan SELEPAS migration_006.

-- Peranti yang terima notification.
create table if not exists public.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  endpoint    text not null unique,
  p256dh      text not null,
  auth        text not null,
  device      text not null default '',
  created_at  timestamptz not null default now()
);
alter table public.push_subscriptions enable row level security;
drop policy if exists own_rows on public.push_subscriptions;
create policy own_rows on public.push_subscriptions for all using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.push_subscriptions to authenticated;
grant all on public.push_subscriptions to service_role;

-- Refund: duit masuk yang bayar balik satu belanja. Dikira tolak belanja, bukan pendapatan.
alter table public.transactions add column if not exists refund_of uuid references public.transactions(id) on delete set null;
