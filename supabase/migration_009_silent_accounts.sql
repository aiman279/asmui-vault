-- Migration 009: akaun yang app bank dia tak bagi notification duit masuk (contoh MAE / Maybank).
-- Transfer keluar ke nama sendiri tanpa pasangan dianggap masuk ke akaun ni.
alter table public.accounts add column if not exists no_incoming_alerts boolean not null default false;
update public.accounts set no_incoming_alerts = true where name ilike 'maybank%';
