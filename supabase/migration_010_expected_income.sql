-- Migration 010: pendapatan dijangka (gaji dan lain-lain) untuk kiraan "Masih milik kau bulan ni".
-- Setiap bulan, bila duit tu masuk, tekan "Dah masuk" dan satu rekod arrival disimpan untuk bulan tu.
-- Selamat dijalankan lebih dari sekali.

create table if not exists public.expected_incomes (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name         text not null,
  amount       numeric(12, 2) not null check (amount > 0),
  day          int not null default 25 check (day between 1 and 31),
  account_id   uuid references public.accounts(id) on delete set null,
  category_id  text not null default 'salary',
  active       boolean not null default true,
  created_at   timestamptz not null default now()
);

create table if not exists public.expected_income_arrivals (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null default auth.uid() references auth.users(id) on delete cascade,
  expected_id     uuid not null references public.expected_incomes(id) on delete cascade,
  month           text not null,         -- 'YYYY-MM'
  amount          numeric(12, 2) not null,
  occurred_at     timestamptz not null default now(),
  transaction_id  uuid references public.transactions(id) on delete set null,
  unique (expected_id, month)
);

do $$
declare t text;
begin
  foreach t in array array['expected_incomes', 'expected_income_arrivals'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists own_rows on public.%I', t);
    execute format('create policy own_rows on public.%I for all using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;
