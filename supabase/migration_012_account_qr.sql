-- Migration 012: gambar QR "terima duit" (DuitNow QR) untuk setiap akaun, supaya boleh tunjuk terus dari Sidecash.
-- Disimpan dalam jadual sendiri supaya senarai akaun kekal ringan.
-- Selamat dijalankan lebih dari sekali.

create table if not exists public.account_qr (
  account_id  uuid primary key references public.accounts(id) on delete cascade,
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  image       text not null,                 -- data URL (JPEG, dikecilkan)
  updated_at  timestamptz not null default now()
);

alter table public.account_qr enable row level security;
drop policy if exists own_rows on public.account_qr;
create policy own_rows on public.account_qr for all using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.account_qr to authenticated;
grant all on public.account_qr to service_role;

notify pgrst, 'reload schema';
