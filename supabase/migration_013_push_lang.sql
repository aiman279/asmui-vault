-- Push notifications in the app's language: each device saves the language it uses (en / ms).
alter table public.push_subscriptions add column if not exists lang text not null default 'en';
notify pgrst, 'reload schema';
