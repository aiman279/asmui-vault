# Sidecash v2 — Setup (Supabase + automation Shortcut)

Versi ni tambah **akaun, transfer, kategori custom, auto-log dari notification bank** dan import data Belanje (Disember 2026).
Data disimpan dalam Supabase kau sendiri. UI gelap minimal ala Belanje: Home · Transaksi · + · Driver · Lagi.

## Apa yang baru

| Page | Fungsi |
|---|---|
| **Akaun** (`/`) | Baki setiap akaun, jumlah baki, masuk/keluar bulan ni, belanja terbesar |
| **Transaksi** (`/tx`) | Senarai ikut hari, tapis akaun/jenis/carian, tambah/edit/padam, transfer, "jangan kira dalam laporan", tukar rekod jadi transfer |
| **Driver** (`/driver`) | Bolt + Grab tolak minyak & tol, ikut hari, purata sehari |
| **Semak** (`/semak`) | Notification yang tak pasti, log semua notification, peraturan auto, panduan Shortcut |
| `POST /api/ingest` | Terima notification dari Shortcut → simpan transaksi / padankan transfer |

## 1. Supabase

1. Buat projek baru di <https://supabase.com> (region **Southeast Asia (Singapore)**).
2. **SQL Editor** → tampal isi `supabase/schema.sql` → **Run**.
3. **Authentication → Sign In / Providers → Email**: matikan **Confirm email** (supaya boleh terus log masuk).
4. **Project Settings → API**: salin **Project URL**, **anon public key** dan **service_role key**.

## 2. Vercel — environment variables

Vercel → projek `asmui-vault` → **Settings → Environment Variables** (Production):

| Nama | Nilai |
|---|---|
| `VITE_SUPABASE_URL` | Project URL |
| `VITE_SUPABASE_ANON_KEY` | Publishable key (`sb_publishable_…`) |
| `SUPABASE_URL` | Project URL (sama) |
| `SUPABASE_SERVICE_ROLE_KEY` | Secret key (`sb_secret_…`) — **rahsia, jangan letak dalam kod** |
| `INGEST_TOKEN` | Rentetan rawak panjang. Jana: `openssl rand -hex 24` |
| `OWNER_NAMES` | `MUHAMAD AIMAN ASMU,MUHAMAD AIMAN ASMUI,MUHAMAD AIMAN` |
| `INGEST_USER_ID` | Isi selepas langkah 3 |

Untuk dev local, letak dua yang `VITE_*` dalam `.env.local`.

## 3. Deploy, daftar, import Belanje

1. `npm run deploy` (atau push ke Git kalau Vercel disambung).
2. Buka app → **Daftar** dengan email + kata laluan.
3. Supabase → **Authentication → Users** → salin **User UID** → letak sebagai `INGEST_USER_ID` di Vercel → **Redeploy**.
4. Supabase → **SQL Editor** → jalankan `supabase/seed_belanje.sql`.
   Hasil akhir patut tunjuk: CIMB 75.90 · AEON 842.51 · Maybank 1.00 · TNG 14.00 · Rezeki 150.00.
5. Supabase → **Authentication → Settings**: matikan **Allow new users to sign up** (supaya orang lain tak boleh daftar).

> Baki permulaan CIMB nampak negatif (−3,722.03) sebab Belanje dulu backfill gaji 1 Dis tanpa rekod duit keluar sebelum tu. Baki akhir tetap betul.

## 4. Shortcut automation (iPhone)

Semak dulu endpoint: buka `https://asmui-vault.vercel.app/api/ingest` → patut keluar `"configured": true`.

**Untuk setiap app bank** (TNG eWallet, MAE, AEON Bank, CIMB OCTO MY):

1. Shortcuts → **Automation** → **+** → **Notification** → **App**: pilih app bank → **Run Immediately**, matikan **Notify When Run**.
2. Action **Get Contents of URL**
   - URL: `https://asmui-vault.vercel.app/api/ingest`
   - Method: **POST**
   - Headers: `Authorization` = `Bearer <INGEST_TOKEN>`
   - Request Body: **JSON**
     - `app` (Text) = nama app, contoh `TNG eWallet` (mesti sama dengan "Nama app notification" dalam page Akaun)
     - `title` (Text) = *Shortcut Input → Title*
     - `body` (Text) = *Shortcut Input → Body*

**Apple Pay (kad Maybank):** Automation → **Wallet** → pilih kad → action Get Contents of URL yang sama, JSON:
`source` = `wallet`, `amount` = *Amount*, `merchant` = *Merchant*, `card` = `Maybank`.

Ujian: dalam Shortcut tekan ▶︎ dengan body contoh `Payment of RM1.00 to TEST` → tengok page **Semak → Log terkini**.

## 5. Macam mana auto-log berfungsi

1. **Peraturan "abaikan"** (OTP, promo, GO+ daily earnings / quick cash in) → status *Diabaikan*.
2. Tiada amaun RM → *Diabaikan*.
3. App tak dipetakan ke mana-mana akaun, atau tak pasti masuk/keluar → *Perlu semak* (badge di tab Semak, simpan dengan satu tekan).
4. Notification sama dalam 3 minit → *Pendua*.
5. **Transfer sendiri**: duit keluar dari satu akaun + duit masuk akaun lain, amaun sama dalam 20 minit, dan salah satu sebut nama kau (`OWNER_NAMES`) → dijadikan **satu transfer** (contoh Maybank → AEON). Tak perlu lagi "Make it a transfer".
6. Selain tu → transaksi disimpan dengan kategori dari **peraturan** (MYTEKSI → Grab, PETRON → Minyak, income TNG → Bolt, Trip.com → Travel, …). Ubah/tambah di **Semak → Peraturan auto**.

Teks asal setiap notification disimpan (`raw`) — kalau parser salah baca format bank tertentu, tengok log dan tambah peraturan.

## Seterusnya (fasa 3–4)

- Bil & pinjaman (auto-tick), Who Owes Who, bajet kategori, trip.
- MCP server supaya Claude boleh urus Sidecash terus (macam connector Belanje).

## Scan resit (AI)

1. Dapatkan API key di https://console.anthropic.com → API Keys (perlu tambah kredit, kos ~sen per resit).
2. Vercel → Settings → Environment Variables: `ANTHROPIC_API_KEY` = key tu (Production).
3. Deploy semula. Semak: buka `/api/scan` → `configured: true`.
4. Dalam app: Home → **Scan resit**, atau butang Scan dalam borang tambah rekod.

## Connector Claude (MCP)

1. Vercel → Environment Variables: `MCP_TOKEN` = token rawak panjang (Production) → redeploy.
2. Claude → Settings → Connectors → Add custom connector:
   - Name: Sidecash
   - URL: `https://asmui-vault-three.vercel.app/api/mcp?key=<MCP_TOKEN>`
3. Tools: get_accounts, list_categories, find_transactions, find_transfers, get_spending_summary,
   add_transaction, update_transaction, delete_transaction, add_transfer, delete_transfer,
   convert_to_transfer, get_trips, get_review_queue, resolve_review.

## Peringatan bil (push notification)

1. Jalankan `supabase/migration_007_push_refund.sql`.
2. `node scripts/vapid-keys.mjs` → letak `VAPID_PUBLIC_KEY` dan `VAPID_PRIVATE_KEY` dalam Vercel (Production) → deploy.
3. Buka Sidecash dari icon Home Screen → More → Bill reminders → Allow.
4. Cron `/api/cron` jalan setiap hari 9 pagi (MYT): rekod berulang + notification bil/ansuran yang due dalam 3 hari.
