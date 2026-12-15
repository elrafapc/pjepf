# PJ&PF

## What it is
Household finance manager (2 users, same view): business income, checking account, savings boxes, credit cards with installments, recurring expenses (fixed or % of a base, e.g. 10% of personal income), percentage budget, debts and goals. Scope: @SCOPE.md

## Stack
- Vite + React + TypeScript + React Router
- Vitest + Testing Library, ESLint
- Supabase (email/password Auth, Postgres, RLS)

## Commands
- Install: `npm install`
- Run: `npm run dev` → http://127.0.0.1:5173
- Validate (lint + types + tests + check-private): `npm run validate`  ← run before finishing any task
- Migrations: `supabase/migrations/*.sql`, apply with `npx supabase db push --remote`
- RLS check (local, needs secret key): `npm run rls-check`
- Design tokens: `npm run tokens` (design/tokens.json → src/ui/tokens.css)
- Import (local only): `npm run import:parse -- <file.xlsx>` (dry run; `--write` / `--undo`, see `scripts/import/README.md`)

## Structure
- `src/data/` — ALL Supabase access. The UI never imports the Supabase client.
- `src/domain/` — pure, 100% tested rules: money, month, recurrence, business, percent, installments, balances, budget, goals
- `src/ui/` — design tokens (generated CSS) and the UI kit; screens build only from it
- `src/pages/`, `src/components/` — screens and screen sections
- `design/` — tokens.json, DESIGN.md (rules + UI kit), SCREENS.md (screen specs)
- `scripts/import/` — spreadsheet parser and loader
- `data/` — spreadsheet, CSVs and import reports (NEVER in Git)
- Tests: `*.test.ts(x)` next to the tested file

## Language
- Code, comments, commits, tests and docs in English.
- UI text in pt-BR. Domain terms follow the glossary in README.md (e.g. savings box = "caixinha", percent item = "item em %").
- Exception: `docs/GUIDE.md` (user guide and business rules) is in pt-BR, because it is end-user material like the UI copy.

## Personal data stays out of Git
- Mandatory `.gitignore`: `data/`, `*.xlsx`, `*.xls`, `*.csv`, `*.ods`, `*.ofx`, `.env*` (except `.env.example`), `supabase/.temp/`
- Tests use fake values. Parser fixture in `scripts/import/fixtures/` (made-up spreadsheet, same structure); only that folder is whitelisted.
- `scripts/check-private.mjs` (runs in `validate`): fails if `git ls-files` lists a spreadsheet, CSV, OFX or `.env` outside the exceptions.
- Never paste real values (income, balances, creditor names) into code, tests, commits or issues. Checks against real data only in the local report under `data/`.

## Conventions
- Money in integer cents in the database and domain; format only in the UI (Intl pt-BR, BRL).
- Month = date of day 1 (`2026-12-01`); use helpers from `src/domain/month.ts`.
- Nothing computed is stored (balances, statements, percent item amounts, budget, goal progress).
- Account/savings balances change only through transactions; never an editable field.
- Editing a month never changes another; amount changes are always "from month X on".
- Every table has `household_id` + RLS via `is_member()`; a table without RLS does not pass.
- `.env.local`: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`. `SUPABASE_SECRET_KEY` only in local scripts (scripts/import, scripts/rls-check.ts), never with the VITE_ prefix, never committed.
- Supabase CLI targets the local stack by default: use `--remote` for the linked project (e.g. `npx supabase db push --remote`).
- Supabase mocked in UI tests.
- UI: follow @design/DESIGN.md; use `src/ui` components and CSS variables, never a hardcoded hex/px a token covers; mobile-first, touch targets ≥ 44px, no horizontal scroll at 375px.
- Every new screen must be checked at 375 and 1440 px for horizontal overflow and covered content before it is considered done.
- Do not add dependencies without asking. Do not refactor outside the task. Targeted edits.

## Workflow
- Backlog: @TASKS.md · Decisions: @DECISIONS.md (record new ones there)
- When done: `npm run validate` and check the task in TASKS.md.
- Every task must state whether the feature creates notification items (what, when, interval, snooze, registry source) or explicitly "none". Never notify without an interval and a snooze. The registry is `NOTICE_SOURCES` in `src/components/notices.ts`.
- Any change to a business rule or screen must update docs/GUIDE.md in the same commit, written for non-technical users (no code references).
- No PR or commit checklist exists in the repo; if one is added, include this line in it.
