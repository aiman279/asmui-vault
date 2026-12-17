-- Migration 011: jadual simpanan bulanan. Satu baris untuk setiap bulan: sasaran, dan berapa yang betul-betul disimpan.
-- saved null = belum ditanda; kalau bulan tu dah lepas, app tunjuk "terlepas".
-- Selamat dijalankan lebih dari sekali.

create table if not exists public.saving_plans (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name         text not null,
  account_id   uuid references public.accounts(id) on delete set null,
  created_at   timestamptz not null default now()
);

create table if not exists public.saving_months (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  plan_id      uuid not null references public.saving_plans(id) on delete cascade,
  month        text not null check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),   -- 'YYYY-MM'
  target       numeric(12, 2) not null check (target > 0),
  saved        numeric(12, 2) check (saved > 0),
  saved_at     timestamptz,
  unique (plan_id, month)
);

do $$
declare t text;
begin
  foreach t in array array['saving_plans', 'saving_months'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists own_rows on public.%I', t);
    execute format('create policy own_rows on public.%I for all using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

notify pgrst, 'reload schema';
