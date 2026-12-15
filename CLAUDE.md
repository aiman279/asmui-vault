# asmui-vault — Sidecash

Personal money tracker (formerly A.FLOW) for one user in Malaysia (RM, Malaysia time). Replaces the Belanje app.
Live: https://asmui-vault-three.vercel.app — Vercel project `asmui-vault`, deploys automatically from `main` on GitHub.

## Stack
React 19 + TypeScript + Vite 8 PWA (vite-plugin-pwa), React Router 7. Supabase (Postgres + Auth) over plain REST, no supabase-js
(`src/lib/sb.ts`). Vercel functions in `api/`. Linting with oxlint. npm. No test runner: verify with `npm run build` (runs `tsc -b`).

## Layout
- `src/ledger/` — the app: `useLedger.tsx` (data), `goals.ts`, `EntrySheet.tsx`, `FilterSheet.tsx`, `i18n.ts` (EN default, BM;
  keys are the BM text, add an EN entry for every new string), `pages/` (Home, Transactions, Goals, Travel, Insights, Driver, More…).
- `api/ingest.ts` — bank notifications from an iOS Shortcut (parser in `api/_lib/parse.ts`), own-transfer matching, auto-paying bills.
- `api/cron.ts` — daily 9am MYT: recurring entries + push reminders (`api/_lib/webpush.ts`, `api/_lib/due.ts`).
- `api/mcp.ts` — the Sidecash connector for Claude (MCP over HTTP, `?key=MCP_TOKEN`).
- `api/scan.ts`, `api/statement.ts` — AI receipt/statement reading; hidden in the app unless ANTHROPIC_API_KEY is set (owner chose not to pay).
- `supabase/` — `schema.sql`, `seed_belanje.sql`, `migration_00N_*.sql`. New tables or columns = a new numbered migration the owner runs
  in the Supabase SQL Editor BEFORE deploying code that needs it (say so clearly).

## Rules
- Deploy = push to `main` (Vercel builds it). Only when the owner asks; that request counts as approval.
- Never commit secrets. Env vars live in Vercel (SUPABASE_*, VITE_SUPABASE_*, INGEST_TOKEN, INGEST_USER_ID, OWNER_NAMES, MCP_TOKEN,
  CRON_SECRET, VAPID_*).
- Banks that don't notify money in: MAE (Maybank) and AEON QR payments — see `no_incoming_alerts` and own-transfer logic in ingest.
- Keep note / sender names as the bank wrote them.
