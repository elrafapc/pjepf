# PJ&PF

> Da empresa para o seu bolso.

Personal finance for people who earn through a CNPJ (read "PJ e PF"; pjepf.com.br). Mobile-first household finance manager: business income, checking account, savings boxes, credit cards with installments, recurring expenses (fixed or % of a base), percentage budget and debts.

> Status: in development (MVP). Scope in [SCOPE.md](SCOPE.md).

## Stack

| Layer | Technology | Purpose |
|---|---|---|
| UI | React + TypeScript | Screens and components |
| Build | Vite | Dev server and build |
| Routing | React Router | Navigation between screens |
| Tests | Vitest + Testing Library | Rule and screen tests |
| Quality | ESLint + `tsc` | Lint and type checking |
| Backend | Supabase | Auth, Postgres database, row-level security (RLS) |
| Import | Node, no dependency (`node:zlib` reader) | Bring in spreadsheet history (`scripts/import/`) |
| Hosting | Vercel | Deploy on every push to `main` |

## Prerequisites

- Node.js 24+ (runs `.ts` scripts natively)
- Supabase account (project created, public sign-up disabled)
- Supabase CLI via `npx supabase`

## Getting started

```bash
git clone https://github.com/elrafapc/pjepf.git
cd pjepf
npm install
cp .env.example .env.local   # fill in the keys
npm run dev                  # http://127.0.0.1:5173
```

## Environment variables

| Variable | Where | Notes |
|---|---|---|
| `VITE_SUPABASE_URL` | `.env.local` and Vercel | Project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | `.env.local` and Vercel | Public key |
| `SUPABASE_SECRET_KEY` | `.env.local` only | Used only by local scripts (import, rls-check). Never on Vercel, never with the `VITE_` prefix |

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Start the app locally |
| `npm run validate` | Lint + types + tests + private-data check (required before commit) |
| `npm run build` | Production build |
| `npm run tokens` | Generate `src/ui/tokens.css` from `design/tokens.json` |
| `npx supabase db push --remote` | Apply database migrations to the linked project |
| `npm run rls-check` | Prove users outside a household can't read or write its data |
| `npm run backup` | Export every table to `backups/backup-YYYY-MM-DD-HHmm.json` (local, needs the secret key) |
| `npm run restore -- backups/<file>.json [--dry-run]` | Validate a backup and, without `--dry-run`, load it into an empty project |
| `npm run import:parse -- data/<sheet>.xlsx --backup backups/<file>.json --household <uuid>` | Dry run: what the history import would write, and its checks (writes nothing) |
| `npm run import:parse -- data/<sheet>.xlsx --write --household <uuid> [--create-accounts]` | Load the history as one batch, after typing `IMPORTAR <N> MESES` (`--undo <batch> --household <uuid>` removes it); see `scripts/import/README.md` |

## Project structure

```
src/
  domain/      pure, tested rules (money, month, recurrence, percent, installments, balances, budget, goals)
  data/        single access point to Supabase
  pages/       screens
  ui/          design tokens (generated) and UI kit
  components/  screen sections
supabase/
  migrations/  database schema (SQL)
scripts/
  import/      spreadsheet parser and loader
design/        tokens.json, DESIGN.md, SCREENS.md
data/          spreadsheet and CSVs (not in Git)
```

## Core concepts

- **Household:** data belongs to a household with members; everyone sees the same thing. Members invite each other in Mais → Membros (ADR-057); rows record who entered them.
- **Plan vs. actuals:** monthly items (plan) create transactions (actuals) when marked as paid.
- **Balances:** always computed from transactions; never typed in.
- **Recurrence:** default amount, single-month override, change "from month X on"; editing one month never changes another.
- **Money:** integer cents in the database and code.
- **Goals:** success metrics computed from history (baseline vs. current month).

## Glossary (code → UI in pt-BR)

| Code / docs | UI |
|---|---|
| checking account | conta corrente |
| savings box | caixinha |
| emergency fund | fundo de emergência / reserva de emergência |
| business (CNPJ) | CNPJ |
| owner's salary | pró-labore |
| net profit | saldo final |
| personal income | renda pessoal |
| daily spending / envelope | dia a dia / envelope |
| other outflows | outras saídas |
| percent item | item em % |
| statement | fatura |
| unidentified | não identificado |
| budget | planejamento |
| goal | meta |

## Privacy

Personal financial data never goes into the repository. `.gitignore` blocks spreadsheets, CSVs and env files, and `npm run validate` fails if any of them is tracked.

## Backup

The Supabase free tier has no backups, so export the data yourself (ADR-034). Three ways make the same JSON file; `npm run restore` accepts all of them.

### In the app (Mais → Backup)

- "Fazer backup no Google Drive" saves `backup-YYYY-MM-DD-HHmm.json` into the folder "PJ&PF – Backups" of your Google Drive (created on the first backup). "Baixar no aparelho" saves the file on the device. Both count as the week's backup. "Desconectar Google Drive" revokes access and forgets the folder.
- On a screen 1024px wide or more, once the household is 7 days old, the bell ("Pendências") lists the backup in any ISO week without one. "Fazer agora" opens the full-screen "Backup semanal"; "Lembrar em 1 semana" snoozes it. On phones there is no reminder: use Mais → Backup.
- The file is built in the browser with your session (no secret key). Google access tokens are kept in memory only.
- Apply migration 0009 first: `npx supabase db push --remote`.

Google Cloud setup (once):

1. In [Google Cloud Console](https://console.cloud.google.com/) create a project and enable the **Google Drive API**.
2. OAuth consent screen: user type External, add your two Google accounts as test users, add the scope `.../auth/drive.file`.
3. Credentials → Create credentials → OAuth client ID → **Web application**. Authorized JavaScript origins: `http://127.0.0.1:5173` (and `http://localhost:5173` if you use it). After deploying, add `https://pjepf.com.br` (and the `*.vercel.app` address if you use it). No redirect URI is needed.
4. Put the client ID in `.env.local` as `VITE_GOOGLE_CLIENT_ID=` (and in the Vercel environment variables). It is public, not a secret.

### On the computer (`npm run backup`)

- Run `npm run backup` once a week. It writes `backups/backup-YYYY-MM-DD-HHmm.json` and prints the row count of each table.
- Keep a copy outside the computer, e.g. in a private cloud folder. The file holds real financial data: `backups/` is ignored by Git and `npm run validate` fails if anything under it is tracked.
- Auth users are not exported (no passwords). To restore, create a new, empty Supabase project, apply the migrations (`npx supabase db push --remote`), and create the users again with the same emails. Since migration 0012 every new user needs an invite code (ADR-048): insert one code per member with `creates_household = false` and sign up at `/cadastro` (or use the admin API with `user_metadata.invite_code`); the dashboard's "Add user" sends no code and fails. Restore matches the users by email.
- `npm run restore -- backups/<file>.json --dry-run` checks the file and prints the counts without touching anything. Without `--dry-run` it inserts everything in foreign-key order, and refuses if any app table already has rows. The file's schema version must match the latest migration.

## Admin (invites and access requests)

Since migration 0013 (ADR-049) an admin manages sign-up in the app at `/admin` (link "Admin" in Mais): pending access requests, invites bound to an email, the code list and the general code. No admin email is written in the repository; add one in the Supabase SQL editor (the user must already exist):

```sql
insert into public.admins (user_id)
select id from auth.users where email = lower('<ADMIN_EMAIL>')
on conflict do nothing;
```

The first general code (people type it in "Solicitar acesso" on `/cadastro`; only its hash is stored). Pick a code of at least 8 characters; spaces are dropped and case is ignored:

```sql
update public.signup_settings
   set master_code_hash = extensions.crypt(upper(regexp_replace('<MASTER_CODE>', '\s', '', 'g')), extensions.gen_salt('bf', 10)),
       requests_enabled = true,
       updated_at = now()
 where id;
```

Later changes are made in `/admin` → Código geral.

To add someone to an existing household, a member invites them in Mais → Membros (migration 0020, ADR-057). `scripts/setup-household.sql` is only for restores. Apply migration 0020 before deploying the version that has Membros: the month plan and the statements read `created_by`.

Since migration 0017 (ADR-055) `/admin` → Mensagens lists what people send through "Enviar sugestão". Apply the migration before deploying the version that has it: the Admin screen does not load without it.

## Documentation

- [SCOPE.md](SCOPE.md) — MVP scope and success metric
- [DECISIONS.md](DECISIONS.md) — technical decisions (ADRs)
- [TASKS.md](TASKS.md) — backlog
- [CLAUDE.md](CLAUDE.md) — instructions for Claude Code
- [design/DESIGN.md](design/DESIGN.md) — design rules and UI kit
- [design/SCREENS.md](design/SCREENS.md) — screen specs

## Deployment

Vercel (Hobby), automatic deploy on every push to `main`, served at https://pjepf.com.br. `vercel.json` rewrites every route to `/index.html`, so reloading a page such as `/mes` works.

Do these once, in order.

### 1. Vercel project

Import `elrafapc/pjepf` in Vercel. Framework preset **Vite** (build `npm run build`, output `dist`). Before the first deploy, add these under Settings → Environment Variables:

| Variable | Value |
|---|---|
| `VITE_SUPABASE_URL` | Supabase Project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Supabase Publishable key |
| `VITE_GOOGLE_CLIENT_ID` | Google OAuth client ID (without it only the Drive backup is unavailable) |
| `VITE_INTRO_VIDEO_URL` | Optional link to the 2-minute intro video (without it that first step is hidden) |

These three are all the build reads, and they end up in the public JavaScript. **Never add `SUPABASE_SECRET_KEY` to Vercel**: it bypasses row-level security and is only for local scripts. Values are baked in at build time, so redeploy after changing one.

The database is not deployed by Vercel: apply new migrations with `npx supabase db push --remote`.

### 2. Domain (Cloudflare DNS)

1. Vercel → Settings → Domains: add `pjepf.com.br` and `www.pjepf.com.br` (redirecting to `pjepf.com.br`).
2. Cloudflare → DNS → Records: create the records Vercel shows for each domain, an `A` record for `@` and a `CNAME` for `www`. Remove other `A`, `AAAA` or `CNAME` records on those two names.
3. Set both to **DNS only** (grey cloud), not Proxied: Vercel issues the HTTPS certificate and serves the CDN itself.
4. Wait until Vercel shows both domains as valid.

### 3. Supabase URLs

Authentication → URL Configuration:

- Site URL: `https://pjepf.com.br`
- Redirect URLs: `https://pjepf.com.br/**`, `https://<project>.vercel.app/**` (if you use that address), and `http://127.0.0.1:5173/**` for local development. The password reset link lands on `/redefinir-senha` (ADR-054): the `/**` entries cover it; without a wildcard, list `https://pjepf.com.br/redefinir-senha` and `http://127.0.0.1:5173/redefinir-senha` explicitly, or Supabase sends the link to the Site URL instead

Public sign-up stays disabled.

### 4. Google authorized origins

Google Cloud Console → Credentials → the OAuth client ID → Authorized JavaScript origins:

- `https://pjepf.com.br`
- `https://<project>.vercel.app` (if you use that address)
- keep `http://127.0.0.1:5173` for local development

Origins have no path or trailing slash, and no redirect URI is needed. Preview deployments get new addresses, so Drive backup does not work on them.

### 5. Check

- Log in at https://pjepf.com.br on the phone.
- Open `/mes` and reload: the app loads, not a 404.
- On the computer, Mais → Backup → "Fazer backup no Google Drive" succeeds.
