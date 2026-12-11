# Tasks — PJ&PF

Legend: [ ] todo · [~] in progress · [x] done · ∥ can run in parallel

## Phase 0 — Setup (manual, you)
- [ ] P1 — Create `financas` folder, `git init`, private GitHub repository
- [ ] P2 — Copy to the root: README.md, CLAUDE.md, SCOPE.md, TASKS.md, DECISIONS.md; NEW_FINANCE_SHEET.xlsx into `data/`. No commit before T01 creates .gitignore
- [ ] P3 — Create a project on supabase.com (São Paulo region) → copy Project URL and Publishable key
- [ ] P4 — Supabase → Authentication: turn off "Allow new users to sign up"; create the 2 users (email + password); Site URL and Redirect URLs `http://127.0.0.1:5173`
- [ ] P5 — Create `.env.local` with `VITE_SUPABASE_URL=` and `VITE_SUPABASE_PUBLISHABLE_KEY=`
- [ ] P6 — `npx supabase login` and `npx supabase link --project-ref <ref>` (after T01)
- [ ] P7 — Copy `design/` (tokens.json, DESIGN.md, SCREENS.md) to the repo root

## Phase 1 — Foundation
- [ ] T01 — Base project (Vite + React + TS + Vitest + ESLint) with `validate` script and personal-data protection
  - Files: `package.json`, `vite.config.ts`, `src/main.tsx`, `src/App.tsx`, `.gitignore`, `.env.example`, `scripts/check-private.mjs`
  - Depends on: P1, P2
  - Acceptance: `npm run validate` (lint + types + tests + check-private) passes; `npm run dev` opens at http://127.0.0.1:5173; .gitignore has the list from @CLAUDE.md (data/, *.xlsx, *.xls, *.csv, *.ods, *.ofx, .env* except .env.example, supabase/.temp/; exception scripts/import/fixtures/); `git status` shows neither the spreadsheet nor `.env.local`; check-private fails if a .xlsx/.csv/.env is added to Git (test with a fake file and revert)
- [ ] T02 ∥ — Base domain: money and month
  - Files: `src/domain/money.ts`, `src/domain/month.ts` + tests
  - Depends on: T01
  - Acceptance: `parseBRL("1.234,56") = 123456`; `formatBRL(123456) = "R$ 1.234,56"`; negatives; round half up; `addMonths`, `monthLabel("2026-12-01") = "dez/2026"`, `isBetween(month, start, end?)`
- [ ] T03 — Supabase client + email/password login
  - Files: `src/data/client.ts`, `src/data/auth.ts`, `src/pages/Login.tsx`, `src/App.tsx` + tests
  - Depends on: T01, P3–P5 · allowed dependencies: @supabase/supabase-js, react-router-dom
  - Acceptance: email/password login; session persists on reload; Sign out button; protected route redirects to Login; no sign-up link; UI does not import the client
- [ ] T04 — Household schema + RLS
  - Files: `supabase/migrations/0001_household.sql`, `scripts/setup-household.sql`, `scripts/rls-check.ts`, `src/data/household.ts`
  - Depends on: T03, P6
  - Acceptance: households (name, a percent-base setting since dropped by 0005, envelope_cents default 600000), household_members (household_id, user_id); `is_member()` function; setup-household.sql creates the household and links the 2 emails (emails as parameters, not hardcoded); rls-check proves a user outside the household can neither read nor change anything

## Phase 2 — Core
- [ ] T05 — Finance schema + RLS + types
  - Files: `supabase/migrations/0002_finance.sql`, `src/data/types.ts`, `scripts/rls-check.ts`
  - Depends on: T04
  - Acceptance: tables with household_id and RLS: accounts (type checking/savings/card, name, bank, opening balance, opening date, goal, closing day, due day, archived), categories (name, icon, archived), recurring_items (kind: business_revenue/business_cost/personal_income/fixed/other_outflow, name, default amount, start month, nullable end month, is_owner_salary, category_id), recurring_amounts (item, from month, amount), month_entries (month, null item = one-off, kind, name, amount, status, transaction_id), transactions (account_id, date, competence_month, signed amount, type, category_id, description, transfer_group, invoice_month, installment i/N, purchase_group, month_entry_id, debt_id, import_batch, created_by), debts, debt_balances (month, balance), budget_percentages (null month = global, group, %), month_settings (month, a skip-month flag and an extra amount since dropped by 0005, envelope, closed_at); money as bigint cents; rls-check covers all
- [ ] T06 — Recurrence rule (pure)
  - Files: `src/domain/recurrence.ts` + test
  - Depends on: T02
  - Acceptance: `buildMonth(month, items, amounts, entries)` → month items; precedence: monthly entry > current amount change > default; item outside start/end is hidden; one-off only in its month; tests: override in Mar does not change Feb/Apr; change from Jun applies Jun+ and not May; ended in Sep is gone in Oct
- [ ] T07 — Recurrence and monthly entries data layer
  - Files: `src/data/recurring.ts`, `src/data/monthEntries.ts` + tests
  - Depends on: T05, T06
  - Acceptance: create/edit recurring item; override amount for one month; change amount from a month on; end from a month on; create one-off; mark paid/received and undo
- [x] T07a ∥ — UI foundation: tokens + UI kit + app shell
  - Files: `scripts/build-tokens.mjs`, `src/ui/tokens.css`, `src/ui/*.tsx` + tests, `index.html` (Manrope link), `src/App.tsx` (routes inside AppShell)
  - Depends on: T03 (can run in parallel with T04–T07)
  - Acceptance: `npm run tokens` generates `src/ui/tokens.css` from `design/tokens.json` (light on :root, dark under prefers-color-scheme, type classes, spacing, radius); every component in the @design/DESIGN.md UI kit table exists with a test (render + main interaction); MonthPicker: arrows cross year boundaries, sheet picks year/month, "Ir para o mês atual"; BottomSheet traps focus and closes on Esc; ProgressBar tone switches at 80% and 100%; AppShell + BottomNav wrap all protected routes (placeholder pages for Início, Mês, Contas, Relatórios, Mais); no hardcoded hex outside tokens.css; text contrast ≥ 4.5:1 in both themes
- [ ] T08 — Month: income (business and personal)
  - Files: `src/domain/business.ts` + test, `src/pages/Month.tsx`, `src/components/IncomeSection.tsx`
  - Depends on: T07, T07a
  - Acceptance: net profit = revenue − costs (owner's salary included); personal income = owner's salary + net profit; fake-data test: revenue 10,000.00, costs 3,000.00 (owner's salary 1,000.00) → net profit 7,000.00 and personal income 8,000.00; unreceived revenue shown as "a receber"; previous/next month navigation; edit amount and mark received in ≤ 2 taps
  - T08 follow-up done: Month on the UI kit (MonthPicker, 4 tabs), CNPJ / Pessoa física blocks, InfoTip, Field, ItemFormSheet
- [x] T09 — Accounts: checking and savings boxes
  - Files: `src/domain/balances.ts` + test, `src/data/accounts.ts`, `src/data/transactions.ts` + tests, `src/pages/Accounts.tsx`
  - Depends on: T05, T07a
  - Acceptance: balance = opening + transactions (test); savings box with bank, goal and % reached; movements: deposit (transfer checking → savings), yield, withdrawal only with mandatory reason (highlighted); weekly reconciliation: entering the real checking balance creates an "unidentified" adjustment; marking owner's salary/profit distribution as received (T08) creates income in checking
  - Done: also `src/data/profitDistribution.ts` + `supabase/migrations/0003_profit_distribution.sql` (ADR-017); personal income received also enters checking; undo deletes the transaction
- [x] T09b — Business account (Conta PJ) separate from checking
  - Files: `supabase/migrations/0007_business_account.sql`, `scripts/rls-check.ts`, `src/data/types.ts`, `src/domain/balances.ts`, `src/domain/projection.ts`, `src/data/accounts.ts`, `src/data/transactions.ts`, `src/data/monthEntries.ts`, `src/data/profitDistribution.ts`, `src/components/IncomeSection.tsx`, `src/components/AccountSheets.tsx`, `src/components/BudgetSection.tsx`, `src/pages/Month.tsx`, `src/pages/Accounts.tsx` + tests
  - Depends on: T09, T14
  - Acceptance: account type `business` (one per household, ADR-031, supersedes ADR-007's "the business is not an account" and ADR-017's single profit-distribution row); business revenue received = income into it; business costs paid = expense from it; owner's salary paid = transfer business → checking; profit distributions = any number of transfers business → checking with any amount; undo removes the transaction (both legs of a transfer); without a business account, marking business items is refused with a message pointing to Contas; migration moves the existing `month_settings.profit_transaction_id` income into a business → checking transfer and drops the column; rls-check extended; Contas: "Conta PJ" card first (balance, month statement, "Conferir saldo"), created with the current bank balance; Mês → Entradas summary: Saldo final previsto · Já distribuído no mês · Saldo da Conta PJ, "Registrar distribuição" (amount prefilled with min(Saldo da Conta PJ, saldo final previsto − já distribuído), editable; date), the month's distributions listed, each editable/deletable; projection: income to receive = owner's salary not yet paid + personal income not yet received + max(0, planned net profit − distributed this month); plan base, percent items and budget math unchanged; tests: balances of both accounts through a month, partial distribution, cost higher than planned lowers the business balance, projection uses undistributed profit; revenue 10.000 received, costs 3.000 paid (owner's salary 1.000), distribution 4.000 → Conta PJ 2.000, checking +5.000
- [x] T10 — Month: fixed expenses and other outflows
  - Files: `src/components/ExpenseSection.tsx` + test
  - Depends on: T08, T09
  - Acceptance: month list with planned and paid totals; marking paid creates an expense in checking (undo removes it); one-off in the month; edit this month only or "from this month on"
  - Done: also `src/domain/outflows.ts` + test (planned/paid totals), `checkingOutflow`/`checkingMovement` in `src/domain/balances.ts`, `createPlanExpense` in `src/data/transactions.ts`, `markDone` creates the expense (ADR-018); Saídas tab wired in `src/pages/Month.tsx`
- [x] T11 — Daily spending: quick entry + categories
  - Files: `src/components/QuickExpense.tsx`, `src/pages/Categories.tsx`, `src/data/categories.ts` + tests, `supabase/migrations/0004_default_categories.sql`
  - Depends on: T09
  - Acceptance: fixed "+ Gasto" button → amount, category, optional description, date = today → save (≤ 3 taps); comes out of checking; default categories (pt-BR labels): Supermercado, Restaurante/iFood/Padaria, Farmácia, Transporte, Compras online, Assinaturas, Cuidado pessoal, Casa, Lazer, Outros; create/rename/archive; envelope remaining = envelope − month spending
  - Done: also `src/domain/daily.ts` + test (daily spending, envelope, most-used order), `createDailyExpense` in `src/data/transactions.ts`, `/mais/categorias` route + link in Mais, AppShell takes the "+ Gasto" sheet as a prop (App.tsx wires QuickExpense and remounts the screen after a save), rls-check expects seeded defaults (ADR-020)
- [x] T11a — Edit and delete transactions; rename and delete items
  - Files: `src/data/transactions.ts`, `src/data/monthEntries.ts`, `src/components/TransactionList.tsx`, `src/components/TransactionSheet.tsx`, `src/ui/EditAmountSheet.tsx`, `src/pages/Accounts.tsx`, `src/pages/Month.tsx` + tests
  - Depends on: T11
  - Acceptance: checking statement (Contas): tapping a manual transaction (daily expense, adjustment) opens a BottomSheet to edit amount, category, description, date; "Excluir" with confirmation; balance updates; transactions created from the month plan (paid/received items) are not edited there: the sheet says "Gerado pelo item <nome> do Mês" with a link to it; EditAmountSheet gets a "Nome" field: renaming updates the recurring item (all months) or the one-off entry; one-off entries: "Excluir" with confirmation, deleting its linked transaction too when paid; recurring items keep "Encerrar a partir deste mês" (no hard delete); tests for edit, delete and rename, including the balance after deleting a paid one-off
  - Done: also `transactionOrigin` in `src/domain/balances.ts`, `updateManualTransaction`/`deleteManualTransaction` in `src/data/transactions.ts`, `renameItem`/`deleteOneOff` in `src/data/monthEntries.ts`, `src/ui/ConfirmDelete.tsx` + test, `?aba=` opens a Mês tab (ADR-021); no migration
- [x] T12 — Credit cards and installments
  - Files: `src/domain/installments.ts` + test, `src/data/cards.ts` + test, `src/pages/Cards.tsx`
  - Depends on: T09, T11
  - Acceptance: card with closing and due day; one-time or N-installment purchase, with category; test (closes on 5th, due on 12th): purchase on 12/03 → Dec statement; purchase on 12/06 in 3× of R$ 100.00 → Jan 33.34, Feb 33.33, Mar 33.33; pre-loaded statement per month; entering the real statement amount creates an "unidentified on card" adjustment; paying a statement = transfer checking → card; multiple cards
  - Done: also `src/domain/spending.ts` + test (statement payment is not category spending), `src/components/CardSheets.tsx`, `src/components/InstallmentPicker.tsx`, `src/components/CardSection.tsx` + test (Mês → Cartões), "Pago com" a card + Parcelas in `QuickExpense`, Cartões section in Contas, route `/contas/cartoes/:id` (`?fatura=YYYY-MM`), `transactionOrigin` → `purchase` (ADR-022); no migration
  - Pre-loaded statements entered manually (card detail → "Faturas já existentes"), not imported (ADR-023)
  - T12 follow-up done: BottomSheet centered dialog from 600px; card form wording; "Editar cartão" with delete or archive (`updateCard`, `removeCard`); "Faturas já existentes" add/edit/delete, one per card per month (`updatePreloadedStatement`, `deletePreloadedStatement`), shown as "Parcelas anteriores"; new "Pagar fatura" text (ADR-024); no migration
- [x] T13 — Percentage-based items, generic (no built-in item)
  - Files: `supabase/migrations/0005_percent_items.sql`, `src/domain/percent.ts` + test, `src/domain/recurrence.ts`, `src/data/recurring.ts`, `src/data/monthEntries.ts`, `src/data/household.ts` + tests, `src/ui/ItemFormSheet.tsx`, `src/ui/EditAmountSheet.tsx`, `src/components/ExpenseSection.tsx`, `src/components/IncomeSection.tsx`, `src/pages/HouseholdSettings.tsx` + tests
  - Depends on: T08, T10
  - Acceptance: recurring_items gets amount_type (fixed|percent), percent (basis points), base (gross_revenue|net_profit|personal_income) and, for outflows, budget_group (fixed|contributions|other) (ADR-026); business costs may only use gross_revenue, personal outflows net_profit or personal_income; the percent amount is computed per month from that month's base, rounded half up; fake-data tests: 10% of personal income 8,000.00 → 800.00, DAS 6% of revenue 10,000.00 → 600.00; a % item recalculates when its base changes in that month; "Pular este mês" sets that month to 0 and no other; "Alterar % a partir deste mês" changes the % from a month on; ItemFormSheet "Valor: Fixo | % de…" with a base select; row caption "10% da renda pessoal"; Mês → Saídas: Contribuições card (only when it has items) with an InfoTip (card removed by ADR-030); paid → expense in checking (ADR-018); Mais → Configurações do lar: envelope amount only; no percent item seeded
  - Done: also `src/components/planItemActions.ts` (edit/create shared by Entradas and Saídas), `isSkipped`/`currentPercent` in `src/domain/recurrence.ts`, `outflowGroup` in `src/domain/outflows.ts`, `changePercentFrom` in `src/data/recurring.ts`, `skipMonth` in `src/data/monthEntries.ts`, `updateEnvelope` in `src/data/household.ts`, route `/mais/lar`; one-off outflows carry `budget_group` too (a one-off offering); migration 0005 renames the budget group and drops the built-in percent-base setting from `households` and the skip-month and extra-amount columns from `month_settings` (ADR-026)
- [x] T14 — Budget
  - Files: `src/domain/budget.ts` + test, `src/data/budget.ts`, `src/components/BudgetSection.tsx`
  - Depends on: T10, T11, T12, T13 (percentage items)
  - Acceptance: base = planned personal income; groups and default %: Fixed 28, Cards 25, Daily 22, Contributions 10 (hidden when it has no items; its % then counts as unallocated), Savings 15, Other 0 (global + monthly override, editable, sum = 100); per group: allocated, planned, paid, leftover (allocated − planned); alert when planned > allocated; economic balance = personal income − total planned; fake-data test: base 8,000.00, Fixed 28% → allocated 2,240.00; `src/domain/projection.ts` pure and tested (fake data): month-end cash projection (ADR-025), shown at top of Plano
  - Done: also `src/domain/projection.ts` + test, `src/data/budget.ts` + test (`getBudgetMonth`, month/default percentages, reset), `src/components/ProjectionCard.tsx` (reused by Início in T17), `src/components/BudgetPercentagesForm.tsx`, `src/components/budgetLabels.ts`, `src/components/BudgetSection.tsx` + test (Mês → Plano, "Ajustar % deste mês", "Usar o planejamento padrão"), `src/pages/BudgetDefaults.tsx` + test (route `/mais/planejamento`, link in Mais); `fakeSupabase` upsert takes several rows (ADR-027); no migration
- [x] T14b — Configurable budget groups, default plan, smarter monthly adjustment
  - Files: `supabase/migrations/0006_budget_groups.sql`, `scripts/rls-check.ts`, `src/data/types.ts`, `src/domain/budget.ts` + test, `src/data/budget.ts` + test, `src/data/household.ts`, `src/domain/recurrence.ts`, `src/data/recurring.ts`, `src/data/monthEntries.ts`, `src/components/BudgetSection.tsx` + test, `src/components/BudgetValuesForm.tsx`, `src/pages/BudgetDefaults.tsx` + test, `src/ui/ItemFormSheet.tsx`, `src/components/ExpenseSection.tsx` + test, `src/pages/HouseholdSettings.tsx` (removed)
  - Depends on: T14
  - Acceptance: groups configurable per household (ADR-030, supersedes ADR-010's fixed groups and ADR-026's Contributions group): `budget_groups` (name, kind cards|daily|savings|items, default_type percent|amount, default_value in basis points or cents, sort, archived) seeded per household: Fixos 30,6%, Cartões 12,6%, Dia a dia R$ 6.000,00, Poupança 35,2%, Outros 0%; outflow items reference a group (default Fixos for fixed, Outros for other outflows); existing Contributions items move to Fixos; monthly overrides per group; `households.envelope_cents` dropped after moving its value to the Dia a dia default; composite FKs with household_id, RLS, rls-check extended; Dia a dia's month amount is the month's envelope (weekly pace in T16a reads it); Poupança is a target, never auto-filled; under 100% a "Sem destino: R$ X" line with "Mandar para a Poupança"; saving a month needs exactly 100%; no permanent "Não destinado" row; Mais → Planejamento padrão: each default as % (one decimal) or R$ with the other unit computed from the selected month's base, total, add/rename/archive custom groups (Cartões, Dia a dia, Poupança can't be archived); Configurações do lar removed (it only held the envelope); Plano rows "<Grupo> · 32,0% (padrão 30,6%)" (parentheses only when the month differs), Poupança below its default shows "Abaixo da meta" in `brass`; adjust sheet: % or R$ per group (typing one updates the other), live allocated, planned, leftover, "Previsto pede X% · faltam Y pontos" (`clay`) or "sobram Y pontos", live total, "Mandar para a Poupança", "Cobrir faltas (sai da Poupança)", `brass` warning when Poupança < default, Salvar disabled unless total = 100,0%; ItemFormSheet "Grupo do plano" select for fixed and other outflows; fake-data tests: R$ and % defaults against different bases, sem destino, cover gaps, one-decimal rounding, Dia a dia = envelope, custom group sums, archived group hidden; base R$ 27.814,10 → Fixos 8.511,11 · Cartões 3.504,58 · Dia a dia 6.000,00 · Poupança 9.790,56 · Sem destino 7,85, "Mandar para a Poupança" → Poupança 9.798,41 and 100,0%; base R$ 28.539,55 → Dia a dia stays 6.000,00
  - Done: also `src/components/BudgetValuesForm.tsx` (adjust sheet), `src/components/budgetFormat.ts`, `listItemGroups` for the item form, `defaultItemGroupId`/`itemGroupId`/`sendToSavings`/`coverGaps`/`plannedGap` in `src/domain/budget.ts`; month values keep the % or R$ shape of defaults instead of basis points only, so R$ amounts stay exact (ADR-030); `budget_percentages`, `month_settings.envelope_cents` and `households.envelope_cents` dropped; Configurações do lar removed
- [x] T14a — Auto-logout + hide values
  - Files: `src/data/auth.ts`, `src/ui/useIdleLogout.ts` + test, `src/ui/Money.tsx` + test, `src/ui/HideValues.tsx` (context + eye toggle) + test, `src/ui/AppShell.tsx` (header), existing screens and components that render amounts
  - Depends on: T03, T07a
  - Acceptance: sign out after 15 min without user activity (pointer, key, touch, scroll), and when the tab becomes visible again after more than 15 min hidden; no setting to turn it off (ADR-028); after sign-out the app shows Login; eye toggle in the AppShell header (`aria-label` "Ocultar valores" / "Mostrar valores", `aria-pressed`) masks every amount as "R$ •••••"; the choice is saved per device (localStorage), not in the database; every money value is rendered through one `src/ui/Money` component (props `cents`, `tone?`), and existing amounts (StatCard, ItemRow, ProgressBar, cards, sheets, statements, budget, projection) are refactored to it; inputs being edited (AmountInput) are not masked; tests: idle timer with fake timers, hidden-tab return after 15 min, mask on/off, choice persists across remount, no `formatBRL` call left in screens outside `Money` and inputs
  - Done: also `src/ui/HideValues.tsx` (provider + `HideValuesToggle`), `src/ui/useHideValues.ts`, `src/ui/useMoneyText.ts` (masking formatter for amounts inside strings and aria-labels), `src/ui/noRawAmounts.test.ts` (fails if `formatAmount` is used outside Money and the inputs being edited: AmountInput, the "+ Gasto" keypad display, the R$ fields of the budget forms); `Login` takes a `notice` ("Sua sessão foi encerrada por inatividade."); the AppShell provides the hide-values context; no migration
- [x] T16a — Weekly spending pace
  - Files: `src/domain/weekly.ts` + test, `src/components/WeekPace.tsx`, `src/pages/Dashboard.tsx` + test, `src/ui/ui.css`, `design/SCREENS.md`, `docs/GUIDE.md`
  - Depends on: T11, T14b (envelope = Dia a dia group), T14a (Money)
  - Acceptance: weeks Mon–Sun clipped to the month; weekly limit = the month's Dia a dia envelope × days of that week inside the month ÷ days in the month, half up to the cent, the last week taking the rounding remainder so the weeks add up to the envelope; spent = "À vista" (debit/Pix) Dia a dia expenses dated in the week, card purchases never; no rollover, the month remaining stays shown separately; Início, dark checking card under Dia a dia: "Esta semana (dd–dd/mm): R$ gasto de R$ limite", thin bar, "Dentro do ritmo" / "Acima do ritmo em R$ X" (never color alone), "Ver semanas" opens a sheet with every week's limit, spent and status; a past or future month shows the week list only; tests: dez/2026 with R$ 6.000 (01–06/12 = 1.161,29; full week = 1.354,84; sum 6.000,00), 28-day February, month starting on Monday, card purchase excluded, overspend status
  - Done: ADR-047 (refines ADR-029); no migration
- [ ] T16b — Household members
  - Files: to be listed when the task is planned (invite flow, author label, any migration)
  - Depends on: T16a
  - Acceptance: an existing member invites another by email into the same household; the invited user logs in and sees the same household; transactions and month items record `created_by`; each new entry shows its author ("por Rafael" / "por <nome>"); RLS unchanged (is_member)

- [x] T16c — Invite-only sign-up, no onboarding
  - Files: `supabase/migrations/0012_invite_codes.sql`, `scripts/rls-check.ts`, `src/data/auth.ts` + test, `src/pages/SignUp.tsx` + test, `src/pages/Login.tsx` + test, `src/App.tsx`, `src/ui/ui.css`, `src/domain/backup.ts`, `scripts/backup/backup.test.ts`, `design/SCREENS.md`, `docs/GUIDE.md`
  - Depends on: T04 · no new dependencies
  - Acceptance: `invite_codes` (code pk, created_at, used_by, used_at) with RLS and no client access; a security-definer trigger on `auth.users` insert reads `raw_user_meta_data.invite_code`, refuses the sign-up when it is missing, unknown or used, else marks it used, creates a household with the user as member and only the seeded defaults (categories, budget groups; no accounts, no balances); `/cadastro` (e-mail, senha, confirmar senha, código de convite) calls `signUp` with the code in the metadata, success "Confira seu e-mail para confirmar a conta", pt-BR errors for invalid code, email already registered, weak password; Login links "Criar conta"; rls-check: users created through the trigger see only their own household, refused sign-ups, `invite_codes` unreadable and unwritable by clients; GUIDE "Criar sua conta"
  - Done: also `invite_codes.creates_household` (false = a user without a household, for a second member linked by `scripts/setup-household.sql` or users recreated before a restore), because Supabase Auth inserts dashboard/admin users exactly like sign-ups and the trigger can't exempt them; Login maps `email_not_confirmed`; `invite_codes` is not backed up (ADR-048); migration pushed with `npx supabase db push --remote`, rls-check passes

- [x] T16d — Access requests + admin panel
  - Files: `supabase/migrations/0013_access_requests.sql`, `scripts/rls-check.ts`, `src/domain/invites.ts` + test, `src/data/admin.ts` + test, `src/components/useIsAdmin.ts`, `src/pages/SignUp.tsx` + test, `src/pages/Admin.tsx` + test, `src/pages/More.tsx`, `src/pages/Dashboard.tsx` + test, `src/App.tsx` + test, `src/ui/ui.css`, `src/domain/backup.ts`, `scripts/backup/backup.test.ts`, `README.md`, `design/SCREENS.md`, `docs/GUIDE.md`
  - Depends on: T16c · no new dependencies (pgcrypto is a Postgres extension)
  - Acceptance: `admins` + `is_admin()`; `invite_codes.email` (the trigger requires it to match when set) and `revoked_at`; `signup_settings` (general code hash, `requests_enabled`); `access_requests` (one pending per email, message ≤ 500); `request_access` for anon (generic refusal, max 20 pending); admin-only RPCs `list_requests`, `approve_request`, `reject_request`, `create_invite`, `list_codes`, `revoke_code`, `get_signup_settings`, `set_master_code`, `set_requests_enabled`; no direct table access for clients; `/cadastro` "Tenho um código de convite" | "Solicitar acesso"; `/admin` (Pedidos pendentes with Aprovar → code, Copiar, ready message; Recusar; Gerar convite; Códigos with revoke; Código geral) only for admins, "Admin" in Mais only for admins; an admin without a household logs in and reaches `/admin`; rls-check: non-admins can't call admin RPCs or read the tables, wrong general code refused, email-bound code fails for another email, revoked code fails, an approved code works for its email only
  - Done: ADR-049; apply with `npx supabase db push --remote`, then add the admin and the first general code (README "Admin")

- [x] T15 — Month close
  - Files: `src/components/MonthClose.tsx` + test
  - Depends on: T14
  - Acceptance: shows economic balance and what is still unpaid; "Mover R$ X para caixinha?" → pick a savings box → creates the transfer; closed month is flagged (can be reopened)
  - Done: also `src/domain/monthClose.ts` + test (unpaid, suggestion, default box, checking warning), `src/data/monthClose.ts` + test (`month_settings.closed_at`, `closeMonthWithTransfer` with compensation), `deposit` takes an optional competence `month`, "Fechar mês" card at the end of Plano, "Fechado" badge beside the month picker, edits to a closed month ask first (`Month.tsx`, capture handler) (ADR-032); no migration
- [x] T16 ∥ — Debts
  - Files: `src/data/debts.ts` + test, `src/pages/Debts.tsx`
  - Depends on: T10
  - Acceptance: create debt (name, creditor, total); update monthly outstanding balance; payment = other outflow linked to the debt; payment history; balance evolution chart; apartment financing entered as a debt (through the UI, not a seed)
  - Done: also `supabase/migrations/0008_debts.sql` (debts get start month and optional installment amount/count; `recurring_items.debt_id` and `month_entries.debt_id` for "Dívida vinculada"), `src/domain/debts.ts` + test (outstanding, % paid, pace), `monthsBetween` in `src/domain/month.ts`, `src/components/BalanceChart.tsx` (inline SVG), `src/components/DebtSheets.tsx`, `src/pages/Debts.tsx` + `src/pages/DebtDetail.tsx` + tests (routes `/mais/dividas`, `/mais/dividas/:id`, link in Mais), "Dívida vinculada" in `ItemFormSheet`, `debtId` on month items and transactions, rls-check extended (ADR-033)

## Phase 3 — Views
- [x] T17 — Monthly dashboard (home screen)
  - Files: `src/pages/Dashboard.tsx` + test
  - Depends on: T14, T16
  - Acceptance: personal income; planned × paid per group; checking balance and envelope remaining; savings boxes with goal; unpaid items; month's "unidentified"; economic balance; month navigation; projection card first on Início, "Esta semana" card (T16a) right after it (@design/SCREENS.md)
  - Done: read-only Início with the card order in SCREENS.md §1; also `src/domain/overview.ts` + test (`buildMonthPlan`, shared with Mês → Plano; unpaid bills; "não identificado"), `src/data/dashboard.ts` (ADR-036); slots left for "Esta semana" (T16a) and goals (T22); no migration
- [x] T17b — Dashboard v2 (grid on desktop, stacked on phone) + fixes
  - Files: `design/tokens.json`, `design/DESIGN.md`, `design/SCREENS.md`, `supabase/migrations/0010_due_day.sql`, `src/domain/dashboard.ts` + test, `src/domain/overview.ts`, `src/domain/business.ts`, `src/data/dashboard.ts`, `src/pages/Dashboard.tsx` + test, `src/ui/AppShell.tsx`, `src/ui/TopNav.tsx`, `src/ui/DashCard.tsx`, `src/ui/Donut.tsx`, `src/ui/Sparkline.tsx`, `src/ui/MiniBars.tsx`, `src/ui/PlanBar.tsx`, `src/ui/DueDate.tsx`, `src/ui/ItemFormSheet.tsx`
  - Depends on: T17 · no new dependencies
  - Acceptance: Início matches the mockup "Início — computador (v2)" with the blocks in SCREENS.md §1; ≥ 1024px 12-column grid and top header nav, < 1024px the same blocks stacked with the bottom nav; chart colors only in charts (ADR-037); charts are inline SVG and every amount goes through Money; optional due day (1–31) on recurring items and one-offs; "Não identificado" counts only reconciliation adjustments; Renda pessoal "a receber" = owner's salary not yet received + profit not yet distributed; tapping a nav item scrolls to the top; tests: donut grouping, running balance, due status, unidentified excludes pre-loaded, receivable rule, breakpoint 1023/1024, scroll-to-top
  - Done: also `src/ui/headerSlots.ts` (screens fill the top bar's month and balance slots), `src/ui/useIsDesktop.ts`, `src/ui/scrollToTop.ts`, `personalToReceive` in `src/domain/business.ts`, `DistributionSheet` exported from `IncomeSection`; Dia a dia's "sobra" is allocated − spent (ADR-038); apply migration 0010 with `npx supabase db push --remote`
  - Follow-up done: "Para onde foi o dinheiro" is spending by category (Dia a dia | Cartões | Tudo, top 6 + "Outras") from `src/domain/reports.ts`; "+ Lançar compra" in Mês → Cartões and the card detail opens "+ Gasto" with the card chosen (ADR-039); no migration
- [ ] T18 ∥ — Yearly view
  - Files: `src/pages/Year.tsx` + test
  - Depends on: T17
  - Acceptance: months × groups table (income, each group, savings, economic balance), rows expandable per item; year total and average; tapping a month opens it; readable on the phone (only the table scrolls)
- [ ] T19 ∥ — Spending by category; essential vs superfluous
  - Files: `src/domain/reports.ts` + test, `src/pages/Reports.tsx`, `supabase/migrations/0006_category_need.sql`, `src/data/categories.ts`, `src/pages/Categories.tsx` + tests
  - Depends on: T17
  - Acceptance: spending per category for the month and year (daily + card purchases, statement payments excluded); comparison with previous month and average; top 5 categories; categories get a flag essential|superfluous (migration; defaults: essential Supermercado, Farmácia, Transporte, Casa, Cuidado pessoal, Outros; superfluous Restaurante/iFood/Padaria, Lazer, Compras online, Assinaturas; new categories default to essential), editable in Categorias with a switch; Relatórios tab "Onde economizar": superfluous total for the month and its trend (vs previous month and average), top superfluous categories, savings simulation per category ("Cortando 30% de <categoria>: R$ X/mês, R$ Y/ano", based on the category's monthly average); fake-data tests for the superfluous total and the simulation

## Phase 4 — History and goals
- [ ] T20 ∥ — Spreadsheet parser → CSV
  - Files: `scripts/import/parse.ts` + test, `scripts/import/fixtures/sample.xlsx` (fake), `scripts/import/README.md`
  - Depends on: T05 · allowed dependency: xlsx (SheetJS)
  - Scope: history Jan/2024–Nov/2026 only; Dec/2026 onward lives in the app; no 2027 statements (ADR-023)
  - Acceptance: reads sheets 2024, 2025 and 2026 up to Nov/2026; finds each month and block by label (ENTRADAS, FIXAS, VARIÁVEIS, OUTRAS, RETIRADA, POUPANÇA, RIPC); writes `data/import.csv` (year, month, block, name, amount_cents, paid); reconciliation report in `data/import-report.txt` (CSV totals × spreadsheet totals per month); RETIRADA items become other outflows; VARIÁVEIS items become card statements; savings balance becomes a monthly adjustment; tests use only the fake fixture (3 layouts); nothing outside `data/` contains real values
- [ ] T21 — History load
  - Files: `scripts/import/load.ts` + test
  - Depends on: T20 · uses local `SUPABASE_SECRET_KEY`
  - Scope: Jan/2024–Nov/2026 only (ADR-023); refuses rows from Dec/2026 on
  - Acceptance: writes one-off entries per month into the household; card statements up to Nov/2026 as pre-loaded statements per card; history "uncategorized"; idempotent (running twice does not duplicate, by import_batch); `--dry-run` shows what it would do; manual check: Nov/2026 in the app matches the spreadsheet
- [ ] T21a — Plan vs actual insights
  - Files: `src/domain/planInsights.ts` + test, `src/pages/Reports.tsx`, `src/pages/BudgetDefaults.tsx` + tests
  - Depends on: T14b, T21 (history to compare against)
  - Acceptance: Relatórios tab "Plano × real": each budget group's share of personal income per month (what was actually paid), its average, its variation vs the average and vs the previous month, and the top items driving the variation; Mais → Planejamento padrão: "Sugerir padrão pelo histórico" proposes each group's default as the median share of the last 6 months (one decimal; Dia a dia as R$), shown next to the current default, and the user accepts it or edits before saving (never saved on its own); `src/domain/planInsights.ts` pure and tested with fake data (median with odd/even month counts, months missing a group, variation and top drivers)
- [ ] T22 — Success-metric panel
  - Files: `src/domain/goals.ts` + test, `src/components/GoalPanel.tsx` + test, `supabase/migrations/0007_goals.sql`
  - Depends on: T17, T21
  - Acceptance: goals table (name, metric, baseline start/end month, target %, deadline month); defaults from @SCOPE.md: card statements −80%, cards + daily −50% (baseline Jul–Dec/2026 average, deadline Jun/2027), savings ≥ 15% of personal income for 3 consecutive months, unidentified ≤ 5% of envelope; baseline computed from history, never typed; each goal shows baseline, current month, % change and on-track/off-track status; fake-data test: baseline 10,000.00, current 3,000.00 → −70%, target −80% → off-track; panel on the dashboard

## Phase 5 — Release
- [ ] T23 — Desktop layout + polish
  - Files: `src/ui/AppShell.tsx`, `src/ui/SideNav.tsx` + test, CSS
  - Depends on: T19, T22
  - Acceptance: ≥ 1024px: side nav replaces bottom nav, cards in a 2-column grid; < 768px unchanged from T07a; no horizontal scroll at 375px; every screen checked against @design/SCREENS.md; empty and loading states present
- [x] T24a — Backup: local export and restore of all household data
  - Files: `scripts/backup/shared.ts`, `scripts/backup/export.ts`, `scripts/backup/restore.ts`, `scripts/backup/backup.test.ts`, `package.json`, `.gitignore`, `scripts/check-private.mjs` + test, `README.md`
  - Depends on: T16 (all current tables) · no new dependencies, no Docker
  - Acceptance: `npm run backup` reads every app table with `SUPABASE_SECRET_KEY` and writes `backups/backup-YYYY-MM-DD-HHmm.json` with `{ exportedAt, schemaVersion (latest migration file name), tables: { name: rows[] }, counts }` and prints counts per table; `npm run restore -- <file> [--dry-run]` validates the file (schema version matches, every table present, counts agree), prints counts, and without `--dry-run` inserts into an EMPTY project in foreign-key order, refusing if any app table has rows; `backups/` ignored by Git and check-private fails if a file under it is tracked; README "Backup" section; tests: export shape and counts, restore order, non-empty refusal, dry run changes nothing, table list equals the migrations' tables; secrets are never exported or printed
  - Done: also the file carries `users` (id → email of the members) so restore can remap member and `created_by` ids to the recreated auth users; restore clears the categories and budget groups that the household triggers seed, and links transactions to month entries in a second pass (ADR-034); a dry run never connects; no migration (for the script part)
  - Follow-up done: in-app export and Google Drive backup (ADR-034). Mais → "Backup" (all devices): last backup date, "Fazer backup no Google Drive", "Baixar no aparelho", "Desconectar Google Drive" (revokes the token, forgets the folder). The file is the same JSON as `npm run backup`, built in the browser with the user's session (RLS, no secret key; member emails through `backup_member_emails()`). Google Identity Services token client from Google's script URL, scope `drive.file`, `VITE_GOOGLE_CLIENT_ID`; multipart upload of `backup-YYYY-MM-DD-HHmm.json` into the folder "PJ&PF – Backups" (created once, id in `households.drive_folder_id`; created again if deleted); access tokens in memory only. Weekly prompt only at viewport ≥ 1024px: first open of an ISO week with no backup (Drive or download) → full-screen "Backup semanal" (Drive → consent popup → loader "Realizando backup de dados…" → "Backup salvo ✓ <data>"; "Baixar no aparelho" counts; "Agora não" dismisses for the session and Início shows a brass banner "Backup da semana pendente · Fazer agora", desktop only). Below 1024px: no prompt, no banner, nothing fetched. Errors (popup blocked, consent denied, network, Drive, 30 s timeout) show a pt-BR message and "Baixar no aparelho", never a stuck loader. `npm run restore` accepts files from all three sources. Files: `supabase/migrations/0009_backup_settings.sql` (`households.last_backup_at`, `households.drive_folder_id`, `backup_member_emails()`), `src/domain/backup.ts` (table list, file shape, `validateBackup`, shared with the scripts), `src/domain/backupSchedule.ts` + test (1023 vs 1024, ISO week, prompt/banner state), `src/data/backupExport.ts`, `src/data/backup.ts` + test (timeout, download counts, Drive path), `src/data/googleDrive.ts` + test, `src/components/useBackup.ts`, `BackupCard.tsx` + test, `WeeklyBackup.tsx` + test, `useWeeklyBackup.ts`, Início banner in `Dashboard.tsx`, `rls-check` covers `backup_member_emails`; apply with `npx supabase db push --remote`
- [~] T24 — Deploy to Vercel
  - Files: `vercel.json`, `README.md`
  - Depends on: T23
  - Acceptance: rewrite to index.html; `npm run build` without errors; env vars on Vercel (no secret key); *.vercel.app URL in Supabase Redirect URLs; login works on the phone
  - Prepared: `vercel.json`, README "Deployment" (env vars, pjepf.com.br via Cloudflare DNS, Supabase URLs, Google origins); build passes with no secret key in `dist`. Left (manual): create the Vercel project, DNS, Supabase and Google settings, check login on the phone

## Polish after first deploy
- [x] P-1 — Month open/close, accounts order, income summary, savings withdrawal
  - Files: `src/pages/Month.tsx`, `src/components/MonthClose.tsx`, `src/components/BudgetSection.tsx`, `src/components/IncomeSection.tsx`, `src/pages/Accounts.tsx`, `src/data/profitDistribution.ts` + tests, `design/SCREENS.md`
  - Depends on: T15, T09b · no new dependencies
  - Acceptance: every month is open by default and editing an open month asks nothing; "Fechar mês" next to the month picker opens the close sheet; a closed month shows the badge "Fechado" + "Reabrir mês" next to the picker; in a closed month every edit/add/delete/toggle is blocked with "Mês fechado. Reabra para editar." and a "Reabrir mês" button; reopening changes no data; Contas order: Conta corrente, Cartões, Caixinhas, Conta PJ; Mês → Entradas summary replaces the green box: top row current balances "Conta PJ" and "Conta corrente", bottom row "Saldo final previsto", "Renda pessoal", "Já distribuído no mês", each with an InfoTip; "Já distribuído no mês" = owner's salary paid + profit distributions + any other business → checking transfer of the month; projection, budget and balance math unchanged; "Resgatar" on each savings box: amount (≤ box balance) + short reason → transfer box → checking, shown in clay in the box history; tests: open/closed gating, summary numbers, owner's salary in distributed, withdrawal as transfer
  - Done: "Fechar mês" moved from the end of Plano to the month heading (`MonthClose` reads the budget itself); `toOwnerCents` and `checkingBalanceCents` in `getBusinessMonth`; help buttons stay usable in a closed month (ADR-040); no migration
  - Additions (account colors and statements): accounts (checking, business, savings boxes, cards) have a color from a fixed palette of 10 swatches, each with a strong value (≥ 3:1 on surface, borders and strips) and a soft value (tint), in `design/tokens.json`; migration `accounts.color` with defaults (business yellow, checking red, cards keep their chart colors); color picker in each account's and card's "Editar"; Mês tabs inherit color: Entradas = business account, Saídas = checking, Cartões neutral with each card tile in its color, Plano pine; the selected tab has a colored border + underline, a 4px strip tops the tab content and a sticky caption says "Lançando na <Conta> · <Banco>"; ItemFormSheet and EditAmountSheet show the same strip and where the money moves ("Custo do CNPJ · sai da Conta PJ"); text stays ink/ink-muted and color is never the only cue; Contas: every account card shows its balance and a collapsible "Ver extrato (N)" for the selected month (collapsed by default, cards list the selected statement's purchases), expanded state kept per session; tests: tab color follows account color, caption per tab and form, collapse/expand, palette contrast in both themes
  - Additions done: `src/domain/accountColor.ts`, `supabase/migrations/0011_account_color.sql`, `AccentCaption`, `ColorPicker`, `moneyContext.ts`, `StatementToggle`, `updateAccount`, month picker in Contas (ADR-041); apply with `npx supabase db push --remote`

- [x] P-2 — Purchase date, statement preview, "+ Compra no cartão", save-and-continue
  - Files: `src/domain/installments.ts` + test, `src/components/PurchaseParts.tsx` + test, `src/components/QuickCardPurchase.tsx` + test, `src/components/QuickExpense.tsx` + test, `src/components/CardSheets.tsx`, `src/ui/Toast.tsx` + test, `src/ui/quickEntry.ts`, `src/ui/AppShell.tsx` + test, `src/App.tsx`, `src/pages/Dashboard.tsx` + test, `src/pages/Cards.tsx`, `design/SCREENS.md`, `design/DESIGN.md`
  - Depends on: T12 · no new dependencies
  - Acceptance: card purchases take a purchase date (default today) that decides the first statement (ADR-042): day < closing day → the statement closing that month, ≥ → the next; a closing day past the month's end = its last day; the statement is named by its due month (due day > closing day → closing month, else the next); installments one per following statement, leftover cents on the 1st; tests: closing 25/due 5: 24/12/2026 → jan/2027, 25/12/2026 → fev/2027; closing 3/due 10: 02/03 → mar, 03/03 → abr; closing 31 in February; live preview under the date "Entra na fatura de <mês/ano> (vence <dd/mm>)" and, with installments, "3× de R$ X · última em <mês/ano>"; global "+ Compra no cartão" (top bar from 1024px, Início quick action below it, option inside "+ Gasto"): card (with its color) → date → amount → description → category → installments; "Salvar e lançar outro" (keeps card/account, date, category; clears amount and description; focuses amount; toast "Lançado: <desc> R$ X") and "Salvar e fechar" in both sheets; card form requires closing and due day 1–31 with a pt-BR message
  - Done: `purchasePreview` in `src/domain/installments.ts` (the rule itself was already `invoiceMonthFor`, ADR-022); `StatementPreview` also in the purchase edit sheet; `QuickEntryContext` lets Início open the shell's sheet; no migration: `transactions.date` already is the purchase date, and the `accounts` check constraint from 0002 forbids a card without closing and due days, so no inline "fill the days" prompt is reachable (ADR-042)
- [x] P-2a — "+ Gasto" as the single entry, sheet that fits the screen, why the economic balance is what it is
  - Files: `src/components/QuickExpense.tsx` + test, `src/components/BalanceInsight.tsx`, `src/domain/balanceDrivers.ts` + test, `src/pages/Dashboard.tsx` + test, `src/components/CardSection.tsx` + test, `src/ui/AppShell.tsx` + test, `src/ui/BottomSheet.tsx`, `src/ui/AmountInput.tsx`, `src/ui/ui.css`, `src/App.tsx`, `scripts/quick-expense-layout.test.mjs`, `design/SCREENS.md`
  - Depends on: P-2 · no new dependencies
  - Acceptance: no global "+ Compra no cartão" and no "Lançar compra" in Mês → Cartões; "+ Gasto" fits 375×667 and up with no page scroll (100dvh): fixed amount and context line, one scrolling middle ("Pago com", card fields, categories, description), fixed keypad (44px keys) and save buttons; from 1024px no keypad, the amount is typed in a field; "Débito" renamed "À vista"; date (from the context line), installments and statement preview only with a card; the ⓘ of the "Saldo econômico" pill opens "Por que seu saldo está assim": "Renda pessoal − tudo previsto no mês", top 3 drivers by R$ impact (groups over their allocation, savings below target), "Ver plano do mês" → Mês → Plano of the month; tests: layout, label, card fields, driver ranking, navigation, removed buttons
  - Done: `QuickCardPurchase` and `quickEntry.ts` removed; "+ Lançar compra" stays in the card detail, opening "+ Gasto" with the card chosen (ADR-044); fit checked in headless Chrome at 375×667; no migration
- [x] P-3 — "Ajustar este mês" closes in cents
  - Files: `src/domain/budget.ts` + test, `src/components/BudgetValuesForm.tsx`, `src/components/BudgetSection.tsx` + test, `design/SCREENS.md`
  - Acceptance: validation in cents (Σ group amounts = personal income); total "100,0% · R$ 0,00 sem destino" or "sobram/faltam R$ X", never a rounded % as the error; % → R$ half up with the rounding remainder on one group; "Completar" beside Poupança and in the total line; R$ groups show % with 2 decimals; ADR-043; no migration

- [x] P-4 — A month's card statement is the one due in it; "Sem dados" before the first month
  - Files: `src/domain/installments.ts` + test, `src/domain/dashboard.ts` + test, `src/data/dashboard.ts` + test, `src/pages/Dashboard.tsx` + test, `src/pages/Accounts.tsx` + test, `src/pages/Month.tsx` + test, `src/components/CardSheets.tsx`, `src/components/CardSection.tsx` + test, `design/SCREENS.md`
  - Acceptance: Início, Contas and Mês → Cartões show the statement due in the selected month, "Fatura do mês · vence dd/mm" (closing 25/due 5: dez → 05/12, jan → 05/01); no record → R$ 0,00 + "Sem registro"; 6-month bars and committed total start there; months before the household's first month show "Sem dados neste mês" in Início's pill and Planejamento and in Mês → Plano (ADR-045); no migration
- [x] P-5 — New households start with an empty plan
  - Files: `supabase/migrations/0014_zero_budget_defaults.sql`, `scripts/migrations.test.mjs`, `scripts/rls-check.ts`, `src/domain/budget.ts` + test, `src/domain/backup.ts`, `src/pages/Dashboard.tsx` + test, `src/components/BudgetValuesForm.tsx`, `src/components/BudgetSection.test.tsx`, `design/SCREENS.md`, `docs/GUIDE.md`, `DECISIONS.md`
  - Acceptance: new households seed every budget group at 0% / R$ 0,00 (no envelope, no savings target); existing households untouched; "(padrão …)" and "Abaixo da meta" only for a default the household set; economic balance = income − planned; weekly pace hidden while Dia a dia is 0; the 100% total in "Ajustar este mês" only with income; rls-check checks the zeroed seed
  - Done: ADR-030 amended; apply with `npx supabase db push --remote`

## Docs
- [x] DOC-1 — User guide and business rules (`docs/GUIDE.md`, pt-BR)
  - Files: `docs/GUIDE.md`, `CLAUDE.md`, `TASKS.md`
  - Depends on: none (reads `src/domain/`, DECISIONS.md, design/SCREENS.md)
  - Acceptance: quick guide (monthly flow in 5 steps); concepts (accounts, personal vs PJ income, the three month-end numbers, Dia a dia, não identificado); business rules with the ADR number next to each one; screens (Início, Mês, Contas, Relatórios, Mais) with each block and button; 5–8 FAQ entries; fake values only; features not built yet are marked as such; contradictions between code and ADRs are listed in the reply, not fixed; CLAUDE.md states that business rule or screen changes update the guide in the same commit
  - Follow-up done: in-app help page. `/ajuda` renders `docs/GUIDE.md` (`?raw`, `react-markdown` + `remark-gfm`) with a table of contents and anchors, public, linked from the top bar (new tab), Mais on phones and Login (ADR-046). Files: `src/pages/Help.tsx`, `src/pages/helpHeadings.ts` + `Help.test.tsx`, `src/App.tsx`, `src/ui/AppShell.tsx`, `src/ui/icons.tsx`, `src/ui/ui.css`, `src/pages/More.tsx`, `src/pages/Login.tsx`, `design/SCREENS.md`
- [x] DOC-2 — Rewrite the user guide for non-technical users
  - Files: `docs/GUIDE.md`, `CLAUDE.md`, `src/ui/ui.css`, `src/pages/Help.test.tsx`, `TASKS.md`
  - Acceptance: no references to code, files, decisions or developer terms; plain pt-BR in second person; percent items explained as a kind of fixed expense with neutral examples; each screen has "Para que serve", "O que aparece" and "Como fazer"; worked examples with fake values; short FAQ at the end; replaces DOC-1's ADR numbers

## Post-MVP (suggested order)
- [ ] T25 — PWA (home-screen icon, opens directly); replace re-login after auto-logout with passkey/biometric unlock (ADR-028)
- [ ] T26 — Insights: category trends, overspend alert before month end
- [ ] T27 — Card statement import (CSV/OFX)
- [ ] T28 — Read-only Open Finance: sync for Inter and Santander (checking + card) via an aggregator; to be discussed before planning (ADR first: aggregator, cost, LGPD)
- [ ] T29 — Public sign-up + onboarding wizard (PJ+PF or PF-only; salary as income; initial fixed expenses; plan defaults) and multiple households
- [ ] T30 — Investments (BTC, fixed income)
- [ ] T31 — AI savings coach: suggests strategies from superfluous spending (ADR first: model, cost, privacy)
- [ ] T32 — AI assistant on Início: answers "why is this number like this", remembers notes the user gives, suggests existing reports; to be discussed before planning (ADR first: model, cost, privacy)

---

## Standard prompt (one task per session, /clear between tasks)

TASK: TXX — <one-line goal>
CONTEXT: @CLAUDE.md @SCOPE.md @TASKS.md @DECISIONS.md @<relevant files>
(screen tasks also: @design/DESIGN.md @design/SCREENS.md)
DO:
- Implement TXX as described in TASKS.md
DON'T:
- Refactor outside the scope
- Add dependencies beyond those allowed in the task
ACCEPTANCE:
- TXX criteria in TASKS.md
When done: run `npm run validate` and check TXX in TASKS.md.
