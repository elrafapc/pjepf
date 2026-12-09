# Decisions — Finanças

## ADR-001 — Vite + React + TypeScript + Vitest
- Date: 2026-12-08
- Context: same base as vinil and MyBunker; UI made of forms, lists and tables.
- Decision: Vite + React + TS + React Router; Vitest + Testing Library.
- Alternatives: Next.js — SSR is unnecessary for a logged-in app.
- Consequence: reuses existing setup and knowledge.

## ADR-002 — Supabase with email/password login, no public sign-up
- Date: 2026-12-08
- Context: daily use on the phone by a couple; nobody else may get in.
- Decision: Supabase (Auth, Postgres, RLS). Email/password with persistent session; "Allow new users to sign up" off; users created in the Supabase dashboard.
- Alternatives: magic link — friction every time a phone session expires.
- Consequence: public sign-up screen waits until the app opens to other people.

## ADR-003 — Household model with members
- Date: 2026-12-08
- Context: spouse sees everything; other families in the future.
- Decision: households and household_members tables; every table has household_id; RLS through is_member(household_id).
- Alternatives: data per user_id — spouse could not see it; shared login — no record of who logged what.
- Consequence: multi-household already supported in the database; transactions store created_by.

## ADR-004 — Data access isolated in src/data/
- Date: 2026-12-08
- Context: bank integration (Open Finance) will come later.
- Decision: the UI only calls functions in src/data/; never the Supabase client directly.
- Consequence: a bank source plugs in next to it without touching the UI.

## ADR-005 — Money as integer cents
- Date: 2026-12-08
- Context: floats cause rounding errors (0.1 + 0.2).
- Decision: bigint cents in the database and the domain; BRL formatting only in the UI; round half up to the cent.
- Consequence: parse/format centralized in src/domain/money.ts.

## ADR-006 — Virtual recurrence with on-demand monthly entries
- Date: 2026-12-08
- Context: items show up every month, with single-month overrides and "from month X on" changes; history never changes.
- Decision: recurring_items (template, start, optional end) + recurring_amounts (amount from a given month) + month_entries (monthly override, one-off, status). A pure function builds the month: monthly entry > current amount change > default. A month_entries row exists only when edited or paid.
- Alternatives: generating rows for every month — an amount change requires updating future months and risks altering the past.
- Consequence: rule lives in src/domain/recurrence.ts, 100% tested.

## ADR-007 — Plan separated from actuals (transactions)
- Date: 2026-12-08
- Context: spreadsheet balances were typed in and did not add up.
- Decision: accounts (checking, savings box, card) + transactions (income, expense, transfer, yield, withdrawal, adjustment). Marking an item as paid creates the transaction. Balance = opening balance + transactions; nothing computed is stored. The business (CNPJ) is not an account: it only computes net profit; owner's salary and profit distribution enter checking as income.
- Alternatives: paid status on items only — no real account balance.
- Consequence: every balance screen reads transactions; a manual correction is always an adjustment transaction.

## ADR-008 — Cards: installments per statement month
- Date: 2026-12-08
- Context: installment purchases weigh on future statements; statements up to Mar/2027 already exist.
- Decision: a card stores closing day and due day. A purchase creates N card transactions with invoice_month (due month) and installment i/N; leftover cents go to the 1st installment. An existing statement without detail = "pre-loaded statement" transaction. Payment = transfer checking → card. In the budget, a statement counts in its due month.
- Consequence: category reports add card purchases + daily spending; paying a statement is never an expense (no double counting).

## ADR-009 — Reconciliation exposes the "unidentified" amount
- Date: 2026-12-08
- Context: without bank integration, entries will be missing.
- Decision: entering the real account balance or the real statement amount creates an adjustment transaction for the difference, shown as "unidentified".
- Consequence: discipline indicator visible on the dashboard; goes away once Open Finance arrives.

## ADR-010 — Budget with 6 fixed groups
- Date: 2026-12-08
- Context: spreadsheet percentages became a snapshot of the month instead of a target.
- Decision: groups in code (Fixed, Cards, Daily, Tithe/Offering, Savings, Other); percentages in the database (global default + monthly override). Base = planned personal income (owner's salary + net profit). Tithe = 10% of the same base, except in a "no tithe" month. Daily planned = envelope (default R$ 6,000).
- Consequence: percentage is a target; actuals are shown next to it; changing one month's percentages does not change others.

## ADR-011 — History import via local script
- Date: 2026-12-08
- Context: spreadsheet with 3 layouts (2024, 2025, 2026) and overwritten formulas.
- Decision: Node scripts in scripts/import/: read the .xlsx (SheetJS), find blocks by label, output a normalized CSV for review; separate load step with the secret key, local only, idempotent by import_batch.
- Alternatives: import screen — UI complexity for a one-time job.
- Consequence: secret key never reaches the frontend or Vercel.

## ADR-012 — Hosting on Vercel
- Date: 2026-12-08
- Decision: Vercel Hobby, deploy on every push to main, *.vercel.app address; domain later.
- Consequence: Vercel URL added to Supabase Redirect URLs.

## ADR-013 — English for code and docs, Portuguese for the UI
- Date: 2026-12-08
- Context: repository will be public-facing on GitHub; users are Brazilian.
- Decision: docs, code, comments, commits, tests and Claude Code prompts in English; UI text in pt-BR. Domain terms follow the glossary in README.md.
- Alternatives: i18n now — no second language needed yet.
- Consequence: UI strings live in one place per screen, so i18n can be added later without hunting through logic.

## ADR-014 — Success metrics as relative goals computed from history
- Date: 2026-12-08
- Context: the goal is cutting variable spending (cards), but the repo is public and must not expose real amounts.
- Decision: goals stored as % change vs a baseline period (Jul–Dec/2026 average), computed from imported transactions; guardrail goal (cards + daily) prevents counting a card→debit shift as savings.
- Consequence: depends on the history import (T21); goal values in SCOPE.md stay relative.

## ADR-015 — Design system in the repo, UI kit before screens
- Date: 2026-12-08
- Context: screens must look consistent and match the approved mockups without paying for rework in every screen task.
- Decision: the "Finanças" design system (calm-ledger look, Manrope, pine/brass/clay) lives in `design/tokens.json`, `design/DESIGN.md` and `design/SCREENS.md`; T07a generates `src/ui/tokens.css` and builds the UI kit and app shell once; every screen task composes from `src/ui`. Plain CSS with variables, no UI library.
- Alternatives: a UI library (MUI, Chakra) — another look to fight and more weight; styling each screen ad hoc — inconsistency and rework.
- Consequence: a token change is one edit + `npm run tokens`; mockups stay in the Claude Design canvas as visual reference, not in the repo.

## ADR-016 — Personal income outside the business
- Date: 2026-12-08
- Context: "Outras entradas" (e.g. a sibling's health-plan reimbursement) was ambiguous between business and personal money.
- Decision: renamed "Entradas pessoais", shown in a separate "Pessoa física" block; kind personal_income enters the checking account when received; it is NOT part of net profit, tithe base or budget base.
- Alternatives: count it in personal income — a reimbursement would be tithed and inflate the budget.
- Consequence: it raises the checking balance and, at month close, the leftover suggested for savings.

## ADR-017 — Received income enters checking from the month plan
- Date: 2026-12-08
- Context: T09 links the plan (month entries) to actuals (transactions). The owner's salary and personal income are items with a status, but the profit distribution is net profit, which is computed and has no item.
- Decision: marking received the owner's salary (business cost flagged as such) or a personal-income item creates an `income` transaction in the checking account, competence = the item's month, linked through `month_entries.transaction_id`; undo deletes it. Other business revenue and costs never touch an account. The profit distribution is marked received on its own row ("Distribuição de lucro") with the net profit at that moment; its transaction is linked from `month_settings.profit_transaction_id` (migration 0003). The transaction is created before the status is set, and removed again if that fails. Without a checking account, marking received is refused with a message pointing to Contas.
- Alternatives: a recurring "profit distribution" item — it would duplicate net profit and drift from it; an RPC for atomicity — more SQL for a 2-user app, kept client-side with compensation.
- Consequence: the checking balance follows what was actually received. Changing an amount after it was received does not change its transaction; undo and mark again to fix it.

