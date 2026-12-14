# Sidecash

Personal money tracker for salary + Bolt/Grab side income. Dark, minimal UI (Belanje-style), data in Supabase, auto-logging from bank notifications via iOS Shortcuts.

## Pages

- **Home** — total balance, account cards, Bolt & Grab net, recent transactions
- **Transaksi** — month view, search, filter by type/account, edit any entry, convert to transfer
- **+** — add expense / income / transfer (bottom sheet)
- **Driver** — Bolt + Grab income minus fuel & toll, per day
- **Lagi** — Akaun, Semak notification, Peraturan auto, Setup Shortcut

## Stack

React + TypeScript + Vite (PWA), Supabase (Postgres + Auth, REST), Vercel serverless function `api/ingest.ts`.

Setup: see [SETUP.md](SETUP.md).

```bash
npm install
npm run dev      # needs VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY in .env.local
npm run deploy
```
