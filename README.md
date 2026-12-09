# PJ&PF

> Da empresa para o seu bolso.

Personal finance for people who earn through a CNPJ (read "PJ e PF"; pjepf.com.br). Mobile-first household finance manager: business income, checking account, savings boxes, credit cards with installments, recurring expenses, tithe, percentage budget and debts.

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
| Import | Node + SheetJS (`xlsx`) | Bring in spreadsheet history |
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
| `npm run import:parse -- data/NEW_FINANCE_SHEET.xlsx` | Generate `data/import.csv` for review |
| `npm run import:load -- data/import.csv` | Load history (`--dry-run` to simulate) |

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

- **Household:** data belongs to a household with members; everyone sees the same thing.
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
| business (CNPJ) | CNPJ |
| owner's salary | pró-labore |
| net profit | saldo final |
| personal income | renda pessoal |
| daily spending / envelope | dia a dia / envelope |
| other outflows | outras saídas |
| tithe / offering | dízimo / oferta |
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
- On a screen 1024px wide or more, the first time you open the app in an ISO week without a backup, a full-screen "Backup semanal" asks for one. "Agora não" postpones it for the session and leaves a banner on Início. On phones there is no prompt: use Mais → Backup.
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
- Auth users are not exported (no passwords). To restore, create a new, empty Supabase project, apply the migrations (`npx supabase db push --remote`), and create the users again in the dashboard with the same emails. Restore matches them by email.
- `npm run restore -- backups/<file>.json --dry-run` checks the file and prints the counts without touching anything. Without `--dry-run` it inserts everything in foreign-key order, and refuses if any app table already has rows. The file's schema version must match the latest migration.

## Documentation

- [SCOPE.md](SCOPE.md) — MVP scope and success metric
- [DECISIONS.md](DECISIONS.md) — technical decisions (ADRs)
- [TASKS.md](TASKS.md) — backlog
- [CLAUDE.md](CLAUDE.md) — instructions for Claude Code
- [design/DESIGN.md](design/DESIGN.md) — design rules and UI kit
- [design/SCREENS.md](design/SCREENS.md) — screen specs

## Deployment

Vercel, automatic deploy on every push to `main`. Details in T24.
