# Decisions — PJ&PF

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
- Consequence: every balance screen reads transactions; a manual correction is always an adjustment transaction. The business is an account since ADR-031.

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
- Consequence: percentage is a target; actuals are shown next to it; changing one month's percentages does not change others. The tithe rule and the Tithe/Offering group are superseded by ADR-026: no built-in tithe; the group is Contributions, made of ordinary items.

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
- Consequence: the checking balance follows what was actually received. Changing an amount after it was received does not change its transaction; undo and mark again to fix it. The owner's salary and the profit distribution became transfers from the business account, and the single profit row gave way to several distributions, in ADR-031.

## ADR-018 — Paid outflows leave checking from the month plan
- Date: 2026-12-08
- Context: T10 links fixed expenses and other outflows (month plan) to the checking account, the same way ADR-017 did for income.
- Decision: marking a `fixed` or `other_outflow` item paid creates an `expense` transaction in the checking account (negative amount, competence = the item's month, date = today, description = item name), linked through `month_entries.transaction_id`; undo deletes it. The plan → checking rule is one signed function (`checkingMovement` in `src/domain/balances.ts`: + income, − outflow, 0 = none), so `markDone` stays a single path with the same create-then-mark-and-compensate order as ADR-017. A zero amount only changes status. Without a checking account, marking paid is refused with a message pointing to Contas.
- Alternatives: outflows as status only until the budget (T14) — the checking balance would ignore every paid bill.
- Consequence: the checking balance follows what was actually paid. As with income, changing an amount after it was paid does not change its transaction; undo and mark again to fix it. Card-statement payments (T12) are a transfer checking → card, not an outflow item.

## ADR-019 — Accepted risk: global unique constraints reveal row existence
- Date: 2026-12-08
- Context: `month_entries (recurring_item_id, month)`, `recurring_amounts (recurring_item_id, from_month)` and `debt_balances (debt_id, month)` are unique across all households. Postgres checks a unique index before foreign keys, so a member of another household who already knows a foreign row's UUID can tell from the error code (23505 vs 23503) whether that row has an entry for a month. They can neither read nor link it: composite foreign keys still reject the row. UUIDs are random and never shown across households.
- Decision: accept for now. No trigger; the unique constraints stay as they are (the app's upserts use them as `onConflict` targets).
- Alternatives: a BEFORE INSERT/UPDATE trigger raising 23503 for a foreign reference; adding `household_id` to the unique constraints (changes the app's upserts).
- Consequence: `scripts/rls-check.ts` uses fresh fixtures so its cross-household checks reach the foreign key. Revisit before T29 (public sign-up), when strangers share the database.

## ADR-020 — Daily spending: what it is and where defaults come from
- Date: 2026-12-08
- Context: T11 adds the "+ Gasto" quick entry. The envelope (ADR-010) and later the budget's Daily group need to tell daily spending apart from other checking expenses, without a new transaction type.
- Decision: daily spending = an `expense` in the checking account with a `category_id` and no `month_entry_id` (rule in `src/domain/daily.ts`). Plan items paid from the month (ADR-018) carry a month entry; card purchases (T12) live on the card account; adjustments are their own type. "+ Gasto" saves date = today, competence = that date's month, and, without a description, the category name as description so the statement stays readable. Envelope = the month's `month_settings.envelope_cents` when set, else the household's; remaining = envelope − the month's daily spending (may go negative). Chips are ordered by expense count over the last 90 days; ties keep the category order. Default categories come from migration 0004: a security-definer function seeds the 10 pt-BR defaults (`on conflict do nothing`), run for existing households and by an `after insert` trigger on `households`; nobody can call it directly.
- Alternatives: a `daily` transaction type — a schema change for what category + no month entry already says; seeding from the app — every client would need to know when a household is new.
- Consequence: a future checking expense with a category but outside the plan counts as daily, so new flows (tithe in T13, debt payments in T16) must link a month entry or skip the category. A renamed category does not rename the description of past expenses that used it as fallback.

## ADR-021 — What the statement may edit, and how items are renamed and deleted
- Date: 2026-12-09
- Context: T11a lets mistakes be fixed: a wrong daily expense or adjustment, a misspelled item, a one-off entered by accident. Plan transactions are tied to a month item (ADR-017, ADR-018); editing them in the statement would let the item and the account drift apart.
- Decision: `transactionOrigin` (`src/domain/balances.ts`) classifies a checking transaction: `plan` = has a month entry, or is an income (the profit distribution is the only income without one); `manual` = an expense without a month entry (daily, ADR-020) or an adjustment; `other` = transfers, yields, withdrawals. Only manual ones are edited (amount, category for expenses, description, date) or deleted from Contas; the data layer refuses the rest. An edit keeps the sign; changing the date moves the competence month with it; a daily expense always keeps a category. A plan transaction opens a sheet "Gerado pelo item <nome> do Mês" linking to `/mes/YYYY-MM?aba=saidas|entradas`. Renaming a recurring item updates the item itself, so every month shows the new name (a name has no "from month X on" history); a one-off is renamed in its entry. An unchanged amount is not written, so renaming never pins a month with an override. Only one-offs are deleted; a paid or received one-off has its transaction deleted first (as in undo), then the entry. Recurring items are never deleted: they end from a month on.
- Alternatives: editing plan transactions in the statement: the item would still say "paid R$ X" with a different amount in the account; a hard delete of recurring items: it would erase past months.
- Consequence: transactions already created keep the description they were paid with after a rename, like a renamed category (ADR-020); the plan sheet shows that stored name. No migration: the existing `for all` RLS policies already cover update and delete.

## ADR-022 — Card statements, installments and payments
- Date: 2026-12-09
- Context: T12 brings credit cards into the app on top of ADR-008 (installments per statement month) and ADR-009 (reconciliation). The schema from T05 already has `invoice_month`, `installment_number/count`, `purchase_group` and the `preloaded_statement` type, so the open points were the date rules, signs and how purchases are edited.
- Decision: rules in `src/domain/installments.ts`, data in `src/data/cards.ts`. A purchase on or after the closing day goes to the next statement; when the due day is not after the closing day (closes 28, due 5) the statement is due the month after closing; days past a month's end mean its last day. Card amounts are signed from the card's side: purchases, pre-loaded statements and adjustments that raise a statement are negative; a statement's total is minus everything on it except payments. `competence_month` stays the date's month, as everywhere else; the statement is `invoice_month`, which the budget (T14) uses. A purchase is N `expense` rows (leftover cents on the 1st, at most 24 installments) sharing a `purchase_group`, saved in one request; `transactionOrigin` returns `purchase` for them, and they are edited or deleted only as a whole: the new rows are inserted with the same group, then the old ones deleted, and the new ones removed again if that fails. "Informar fatura real" adds a card `adjustment` on that statement for the difference ("não identificado no cartão"). A pre-loaded statement is dated on its closing day and, like an adjustment, is `manual` (editable and deletable from the card statement). "Pagar fatura" is a transfer checking → card; only the card leg carries `invoice_month`; the UI prefills what is left and refuses more. Spending in category totals = a categorized `expense` (`src/domain/spending.ts`), so a statement payment never counts and the purchase counts once. "Most used first" counts a card purchase once, by its first installment.
- Alternatives: competence = statement month for card rows: two meanings of competence across accounts; editing one installment: the purchase would stop adding up; updating installments in place: a change of count needs inserts and deletes anyway.
- Consequence: no migration. A statement can be overpaid only by reducing it after paying (shown as paid, nothing remaining). Payments are not undone in the app yet; a wrong payment needs a new feature or a manual fix in the database.

## ADR-023 — History import stops at Nov/2026
- Date: 2026-12-09
- Context: T12 made cards usable in the app, including pre-loaded statements. The spreadsheet also holds Dec/2026 and future card statements (2027), which would overlap with what is now entered in the app.
- Decision: T20/T21 import only Jan/2024–Nov/2026. Dec/2026 onward lives in the app: the month plan, purchases and the statements already known at the bank, entered by hand as pre-loaded statements ("Faturas já existentes"). No 2027 statements are imported; the loader refuses rows from Dec/2026 on.
- Alternatives: importing future statements too: they would double what is entered in the app, and the loader would have to merge with live data.
- Consequence: the Definition of done check "Dec/2026 matches the spreadsheet" becomes a manual entry check, and the import check is Nov/2026. The Jul–Dec/2026 goal baseline (ADR-014) mixes imported months (Jul–Nov) with Dec entered in the app.

## ADR-024 — Card edit, delete vs archive, one pre-loaded amount per statement
- Date: 2026-12-09
- Context: T12 follow-up: cards could not be fixed or removed, and pre-loaded statements could only be added to an empty statement.
- Decision: "Editar cartão" changes name, bank, closing and due days; purchases already logged keep their statements (installments are never recomputed). "Excluir" deletes a card with no transactions; a card with any transaction (purchase, pre-loaded statement, adjustment, payment) is archived (`accounts.archived`), which hides it from Contas, Mês → Cartões and "+ Gasto" and keeps its history; the transactions foreign key also forbids deleting it. A pre-loaded statement is at most one per card and statement month, checked in `src/data/cards.ts` before insert and update (`PreloadedStatementExistsError`); editing its month moves its date to that statement's closing day. Purchases logged in the app add to it, and the statement shows it as "Parcelas anteriores". A pre-loaded statement opens its own sheet (month + amount), not the generic adjustment sheet. `BottomSheet` opens as a centered dialog from 600px wide, decided in JS (`matchMedia`) so tests can check it.
- Alternatives: a partial unique index for pre-loaded statements: one more migration for a 2-user app (can be added later without changing the app); deleting a card with its transactions: it would rewrite past checking balances through orphaned payment legs.
- Consequence: no migration. An archived card can't be restored from the app yet, and it is still reachable by its URL (shown as archived, read-only). Two pre-loaded amounts saved at the same moment by both users could slip past the check.

## ADR-025 — Month-end cash projection, separate from the economic balance
- Date: 2026-12-09
- Context: the economic balance (T14) says whether the month's plan adds up (personal income − total planned), but not whether the checking account will run short before month end. The household needs to see, at any moment, what is left in checking once everything still pending happens.
- Decision: a cash-based projection in `src/domain/projection.ts`, pure and tested: projected month-end balance = checking balance now + income not yet received this month (owner's salary, profit distribution, personal income) − outflows not yet paid (fixed, other outflows, what is left to pay on card statements due this month, contributions) − daily envelope remaining (never below 0) − planned savings not yet transferred. Only what lands in or leaves checking counts: business revenue and costs other than the owner's salary are excluded (ADR-007), and personal income is included (ADR-016), unlike the economic balance. Computed on every render from the plan and transactions, never stored. Shown as the first card on Início (T17) and at the top of Mês → Plano (T14), with the 5-line breakdown; a negative result shows "▲ Vai faltar R$ X" in `clay`.
- Alternatives: reuse the economic balance: it is plan-based and ignores the current balance and what was already paid; store a projected balance: it would drift as soon as anything is paid or received.
- Consequence: two different month-end numbers on screen, so labels and help texts must keep them apart ("Saldo projetado" = cash in checking; "Saldo econômico" = plan). The projection depends on T13 (percentage items) and T14 (planned savings), so it lands with T14.

## ADR-026 — Percentage-based items; tithe is an ordinary item
- Date: 2026-12-09
- Context: ADR-010 made the tithe a built-in rule (10% of personal income, a "no tithe" switch, a base setting per household). Not every household tithes, the rate and base differ, and the same need shows up elsewhere: the business tax (DAS) is a percentage of revenue. A built-in rule fits only one of these.
- Decision: supersedes the tithe part of ADR-010. Any recurring item has `amount_type` fixed or percent; a percent item stores `percent` in basis points (1000 = 10%) and a `base`. Business costs may only use `gross_revenue`; personal outflows (`fixed`, `other_outflow`) use `net_profit` or `personal_income`; revenue and personal income items are always fixed. The month's amount = percent × that month's base, rounded half up, never below 0 (a loss makes it 0), computed in `buildMonth` (`src/domain/percent.ts`) in order: revenue → percent business costs → net profit and personal income → percent outflows, so it follows its base whenever the base changes in that month. Precedence stays ADR-006: a month entry's amount wins, and for a percent item the only one the app writes is 0 ("Pular este mês", undone by "Voltar a calcular"). "Alterar % a partir deste mês" adds a `recurring_amounts` row carrying `percent` instead of `amount_cents`. Amount type and base are fixed at creation. Outflows get a `budget_group` (fixed, contributions, other; null = by kind) on the item or one-off entry; the budget group "Tithe/Offering" becomes "Contributions" (UI "Contribuições"), shown only when it has items. Paying works as ADR-018. The built-in pieces go away (migration 0005): `households.tithe_base`, `month_settings.no_tithe` and `offering_cents`. No tithe item is seeded; the household creates one in Mês → Saídas.
- Alternatives: keep the built-in tithe plus a separate DAS rule: two special cases instead of one general one; store the computed amount: it would drift when revenue or costs change.
- Consequence: a paid percent item keeps the amount it was paid with if its base changes later (undo and pay again, as ADR-018). A tithe that should vary per month is skipped or its % changed from a month on, never typed as an amount. In T14 the Contributions % counts as unallocated when the month has no contribution items.

## ADR-027 — What each budget group plans and pays; how percentages are stored
- Date: 2026-12-09
- Context: T14 builds the budget (ADR-010) and the month-end projection (ADR-025). The task fixed the groups and the base; open points were what "planned" and "paid" mean for groups that are not plan items, and how a monthly override sits next to the household default.
- Decision: rules in `src/domain/budget.ts`, inputs read by `getBudgetMonth` (`src/data/budget.ts`). Base = planned personal income; allocated = group % × base, rounded half up, 0 when the base is not positive. Fixed, Contributions and Other plan their outflow items (`outflowGroup`) and pay the ones marked paid. Cards plan the statements due in the month on the active cards (the ones Mês → Cartões shows, ADR-024) and pay what was paid against them. Daily plans the month's envelope (its own, else the household's) and pays the month's daily spending (ADR-020). Savings plans its allocation (the target is the plan) and pays the deposits into savings boxes in the month (the positive transfer leg on a box; yields and withdrawals do not count). Leftover = allocated − planned; planned > allocated shows "▲ R$ X acima do destinado" in `clay`. Contributions without items is hidden and its % shown as "Não destinado" (ADR-026). Economic balance = personal income − the sum of planned of the groups shown, so planned savings count as spent. Percentages are basis points in the code and `numeric(5,2)` percent in `budget_percentages`; a level (month null = household default, or one month) is always saved as all six groups summing to 100%, in one upsert; "Usar o planejamento padrão" deletes the month's rows. A month resolves its own rows, else the household's, else the built-in defaults (28/25/22/10/15/0). The projection uses the same savings allocation and card remaining, and counts the profit distribution until it is received.
- Alternatives: savings planned = deposits made: the group would never show what is still to move; daily planned = max(envelope, spent): an overspent envelope would hide inside the plan instead of showing in paid; storing only the groups that differ from the default: a later change to the default would silently change an overridden month.
- Consequence: no migration (the table exists since 0002; 0005 renamed the group). The Plano tab reads its inputs again whenever the month's items reload (an item paid or received) and when the screen remounts after a "+ Gasto", so the projection follows without a page reload. Paying a statement in Mês → Cartões shows in Plano on the next tab switch. Upserting the default relies on the `nulls not distinct` unique key treating a null month as equal.

## ADR-028 — Auto-logout after 15 minutes, no opt-out; hide values per device
- Date: 2026-12-09
- Context: the app holds the household's whole financial life and lives on phones that get lent, left on tables and shown to others. The Supabase session persists (ADR-002), so an unlocked phone means open finances. Amounts can also be read over a shoulder in public.
- Decision: the app signs out after 15 minutes without activity (pointer, key, touch, scroll) and when the tab becomes visible again after more than 15 minutes hidden; the check runs in the client (a timer plus `visibilitychange`), and there is no setting to turn it off. An eye toggle in the AppShell header masks every amount as "R$ •••••"; the choice is saved per device (localStorage), since each phone has its own context. Every amount renders through one `src/ui/Money` component, so masking is one switch and no screen can forget it; inputs being edited are not masked.
- Alternatives: a configurable timeout or opt-out: the protection would be turned off on exactly the phones that need it; Supabase session lifetime alone: it is long-lived by design and does not react to idleness; hide values stored per user in the database: the same person may want values shown at home and hidden on the phone.
- Consequence: re-login every time the app is reopened after a break adds friction to the "+ Gasto" quick entry (≤ 3 taps). Planned fix: with the PWA (T25), unlock by passkey/biometrics instead of typing the password. Until then the 3-tap target is measured from an active session.

## ADR-029 — Weekly spending pace derived from the monthly envelope
- Date: 2026-12-09
- Context: the daily envelope (ADR-020) is monthly, so overspending shows only late in the month. The household wants a weekly pace to correct course early, without a second budget to maintain.
- Decision: the monthly envelope stays the only source. Rules in `src/domain/weekly.ts`, pure: daily rate = envelope ÷ days in the month; weekly limit = daily rate × the days of that week (Mon–Sun) inside the month, so partial first and last weeks get smaller limits and the week limits add up to the envelope, give or take rounding (each limit rounded half up to the cent); a month spanning 5 or 6 weeks needs no special case. Week spending = daily expenses from checking (debit/Pix, ADR-020); card purchases do not count here: they stay in the Cards budget group and in the cards + daily goal (ADR-014). No rollover: an unspent or overspent week does not change the next one's limit. A month pace line compares spent so far with daily rate × days elapsed.
- Alternatives: a separately typed weekly budget: two numbers that drift apart; including card purchases: a card purchase would count in the week and again in its statement month, and installments would distort the pace; rollover between weeks: one bad week would make the rest of the month meaningless, and one good week would license a splurge.
- Consequence: a week crossing a month boundary is split, each part measured against its own month's envelope. Moving spending from debit to card lowers the weekly number, which is why the guardrail goal (cards + daily) stays the measure of real cuts.

## ADR-030 — Configurable budget groups, each with a % or R$ default
- Date: 2026-12-09
- Context: the six fixed groups (ADR-010) and the Contributions group (ADR-026) did not fit how the household plans: the daily envelope is a fixed amount, not a share of income; contributions belong with the fixed bills; other households need groups of their own. A month whose percentages left something unassigned kept a permanent "Não destinado" row instead of asking where the money goes.
- Decision: supersedes ADR-010's fixed groups and ADR-026's Contributions group. Groups live in `budget_groups` per household (migration 0006): name, kind (`cards`, `daily`, `savings` — exactly one each, never archived — or `items`, any number, archivable), a default that is either a percent of the month's base (basis points, one decimal: multiples of 10) or a fixed amount (cents), sort and archived. Seeded for every household: Fixos 30,6%, Cartões 12,6%, Dia a dia R$ 6.000,00 (the old `households.envelope_cents`, which is dropped), Poupança 35,2%, Outros 0%. A month may override any group with a % or an amount (`budget_month_values`); a group without a month value follows its default. Allocated = the amount, or % × base rounded half up (0 when the base is not positive), so an amount default stays the same whatever the base. What each kind plans and pays stays ADR-027: `items` groups plan their outflow items, `cards` the statements due, `daily` its own allocation, which IS the month's envelope (ADR-020; the weekly pace in T16a and the projection read it), `savings` its allocation, a target that is never filled automatically. Outflow items and one-off outflows reference a group (`budget_group_id`); null, or an archived group, falls back to the kind's default group: the first items group by sort (Fixos) for fixed, the items group named "Outros" (else the last items group) for other outflows. Existing Contributions items move to Fixos. Unallocated ("Sem destino") = base − the sum of allocations; it shows only when positive, with "Mandar para a Poupança", which adds it to Poupança as an amount; there is no permanent unallocated row. "Cobrir faltas (sai da Poupança)" sets every short group (planned > allocated) to exactly its planned amount and lowers Poupança by the total raised (never below 0). A month is saved only when the allocations add up to the base to the cent ("100,0%"); a total that is off but would round to 100,0% is shown as 99,9% or 100,1%. The household default is not required to reach 100%, since an amount default makes the total depend on the month's base; Planejamento padrão shows the total against the selected month's base. Plano rows show the month's share with one decimal and "(padrão …)" only when the month's allocation differs from the default's; Poupança below its default shows "Abaixo da meta" in `brass`.
- Alternatives: month overrides in basis points only (as first asked): an amount such as Dia a dia R$ 6.000,00 or Poupança after "Mandar para a Poupança" (R$ 9.798,41 on a base of R$ 27.814,10) cannot be stored exactly as a percent, so month values keep the same % or R$ shape as defaults; keeping the six fixed groups with an envelope setting next to them: two places for the same number; requiring the default to sum to 100%: impossible to keep with an amount default as the base changes month to month.
- Consequence: the adjust sheet and the defaults page share the % ↔ R$ conversion; the old `budget_percentages` table, `month_settings.envelope_cents` and `households.envelope_cents` are gone (month percentages are carried over to one decimal, Contributions' % added to Fixos; a month envelope becomes that month's Dia a dia amount); Configurações do lar is removed until it has something to configure. Changing a recurring item's group after creation is not in the app yet.

## ADR-031 — Business account (Conta PJ): the company's money is an account
- Date: 2026-12-09
- Context: ADR-007 kept the business (CNPJ) out of the accounts: it only computed net profit, and ADR-017 moved that profit into checking as a single "Distribuição de lucro" row, all at once, for the planned amount. In practice the company's bank account holds real money: revenue lands there, costs leave from there, and the profit is taken out in several withdrawals of any amount, limited by what is actually in the account. A cost higher than planned leaves less to distribute, which the old model could not show.
- Decision: supersedes ADR-007's "the business is not an account" and ADR-017's single profit-distribution row. A new account type `business` ("Conta PJ"), at most one per household (partial unique index, migration 0007), created with the current bank balance as its opening balance. Marking a month item done moves money by kind (`planMovement` in `src/domain/balances.ts`): business revenue received = `income` into the business account; a business cost paid = `expense` out of it (no category, so never daily spending); the owner's salary paid = a `transfer` business → checking (two legs sharing a `transfer_group`, both carrying the month entry; the entry's `transaction_id` points at the checking leg); personal income and outflows stay as ADR-017/ADR-018. Undo deletes the transaction, or both legs of a transfer. Without a business account, marking a business item done is refused (`NoBusinessAccountError`) with a message pointing to Contas. A profit distribution is a transfer business → checking without a month entry, with any amount and date, competence = the Mês screen's month; any number per month, each editable and deletable from Mês → Entradas (`src/data/profitDistribution.ts`); one larger than the business balance is refused. "Já distribuído no mês" = the sum of the month's distributions; "Registrar distribuição" prefills min(business balance, planned net profit − already distributed), never below 0. The plan does not change: net profit, personal income (owner's salary + planned net profit), the base of percent items and the budget stay plan-based (ADR-026, ADR-030). The projection (ADR-025) counts, as income still to come into checking, the owner's salary not yet paid, personal income not yet received and max(0, planned net profit − distributed this month). Migration 0007 turns each `month_settings.profit_transaction_id` income into the checking leg of a business → checking transfer, creating a "Conta PJ" for households that need one with an opening balance that cancels the moved legs (so it starts at R$ 0,00 until "Conferir saldo"), and drops the column.
- Alternatives: keep the business outside the accounts and allow several profit rows: nothing would cap a distribution at what the company actually holds, and a cost overrun would stay invisible; a `distribution` transaction type: a transfer already says it, and a business account's transfers without a month entry can only be distributions.
- Consequence: Contas shows "Conta PJ" first with its balance, statement and "Conferir saldo". Owner's salary and income marked received before 0007 keep their `income` transaction into checking, and business items marked done before it moved nothing; the Conta PJ balance is right from the moment it is reconciled. Distributions show in both statements as transfers described "Distribuição de lucro"; they are changed from Mês → Entradas, not from the statement.

## ADR-032 — Month close: a flag plus an optional transfer to a savings box
- Date: 2026-12-09
- Context: T15 lets the household finish a month: see what is still unpaid, move what the plan left for savings (and any leftover) into a caixinha, and mark the month as done.
- Decision: rules in `src/domain/monthClose.ts`, pure. Still unpaid = pending fixed and other outflow items. Suggested amount = missing savings (Poupança allocated − deposits already made in the month, never below 0) + the economic balance when positive; the user may edit it. Preselected box: the first below its goal, else the one named "Excedente", else the first. A brass warning shows when the amount is above the checking balance, but does not block. "Transferir e fechar" is a deposit checking → box (ADR-027's savings count) with the closed month as competence, then the flag; if the flag fails the transfer is removed. "Fechar sem transferir" only flags. The flag is `month_settings.closed_at` (column since 0002, so no migration). Closing changes no budget or projection rule. Reopening clears the flag and keeps any transfer already made. Editing a closed month is not blocked: the first tap on a control inside the month's tab asks "Editar mesmo assim?", once per month per visit; the tap is not replayed.
- Alternatives: locking closed months: a late bill would have no way in; asking per field: too noisy.
- Consequence: the confirmation is a generic capture handler in `Month.tsx` (buttons, inputs, selects; anything inside `data-closed-exempt` passes), so new controls are covered without work. Closing a past month later puts its savings transfer in that month's competence even though the date is today.

## ADR-033 — Debts: the bank's balance is the truth; payments come from linked plan items
- Date: 2026-12-09
- Context: T16 tracks debts paid outside the cards (financing, loans). The household already has the balance on the bank statement every month; computing interest or an amortization schedule would only disagree with it.
- Decision: rules in `src/domain/debts.ts`, pure; data in `src/data/debts.ts`. A debt has a name, creditor, original amount (`total_cents`), start month and, optionally, an installment amount and count (informational only). What is owed = the latest `debt_balances` row (one per debt and month, typed from the statement, editable and deletable), else the original amount. % paid = (original − owed) ÷ original, one decimal, clamped to 0–100% (a balance above the original, from interest, shows 0%). Pace = (oldest − latest balance of the last 6 updates) ÷ the months between them, rounded half up to the cent; months left = owed ÷ that, rounded up; the payoff month counts from the latest update. No pace with fewer than 2 updates, when the balance did not fall, or at zero. A debt at zero can be archived (and reactivated); it moves to "Quitadas", leaves the "Dívida vinculada" select and keeps its history. A payment is an ordinary checking expense created by paying a fixed or other-outflow plan item that points at the debt (`recurring_items.debt_id`, or `month_entries.debt_id` for a one-off; migration 0008, composite foreign keys keep it in the household): `markDone` puts `transactions.debt_id` on it, undo deletes it, so the payment list is the transactions with that `debt_id`. It carries a month entry, so it is not daily spending (ADR-020). Payments do not change the balance: the balance only changes when the bank's number is typed.
- Alternatives: lowering the balance by each payment: it would drift from the bank (interest, fees) and need undo rules; an amortization schedule from the installment fields: wrong as soon as the creditor recalculates; a separate "debt payment" transaction type: a linked expense already says it.
- Consequence: the link is chosen when the item is created; changing it later is not in the app yet. Paying a debt outside the plan (a one-off amortization) is a one-off outflow linked to the debt. The evolution chart is a plain SVG over the updates, with the amounts in the list below it. Apply migration 0008 with `npx supabase db push --remote` before using debts.

## ADR-034 — Weekly local JSON backup with the secret key; files stay out of Git
- Date: 2026-12-09
- Context: the Supabase free tier has no backups, and the app now holds the household's whole financial history. A lost or paused project would lose it.
- Decision: `npm run backup` (`scripts/backup/export.ts`) reads every app table with the secret key and writes `backups/backup-YYYY-MM-DD-HHmm.json`: `{ exportedAt, schemaVersion, users, tables, counts }`. `schemaVersion` is the latest migration file name, so a restore into a project on another schema is refused. `users` maps the members' ids to their emails and nothing else; auth users, passwords and keys are never exported or printed. `npm run restore -- <file> [--dry-run]` validates the file and, without `--dry-run`, inserts into an empty project in foreign-key order (`TABLES` in `scripts/backup/shared.ts`, kept equal to the migrations' tables by a test); it refuses if any app table already has rows. The transactions ↔ month entries cycle is broken by inserting transactions without `month_entry_id` and setting it afterwards; the categories and budget groups seeded by the household triggers (0004, 0006) are deleted before the backup's own rows go in; member and `created_by` ids are remapped by email to the auth users recreated in the dashboard. A dry run never connects. `backups/` is in `.gitignore` and check-private fails if anything under it is tracked. The file is written readable by its owner only. The backup is run by hand once a week.
- Alternatives: `pg_dump` — needs the database password and Docker or a local client; Supabase paid backups — a cost for a two-person app; a scheduled job — would need the secret key in a hosted place (ADR-011).
- Consequence: a new table needs a line in `TABLES`, and the test fails until it is there. The backup holds real data: it is copied only to a private place outside the computer. Restore needs the same migrations applied and the same two emails created in Auth first.
- Update (in-app backup, 2026-12-09): the same file can also be made inside the app, since a weekly manual command is easy to forget. Mais → Backup builds it in the browser with the user's own session (RLS limits it to the household; no secret key reaches the browser) and either saves it to Google Drive or downloads it; both count as the week's backup (`households.last_backup_at`, migration 0009). The member emails that restore needs come from `backup_member_emails()`, a security-definer function that answers members of that household only (`auth.users` is not readable by clients). Drive: Google Identity Services token client loaded from Google's script URL, scope `drive.file` only (the app sees just the files it creates), client id in `VITE_GOOGLE_CLIENT_ID` (public, not a secret); the file goes into the folder "PJ&PF – Backups", created once and remembered in `households.drive_folder_id` (created again if it was deleted). Access tokens stay in memory: never in the database or localStorage; "Desconectar Google Drive" revokes the token and forgets the folder. The weekly prompt exists only at viewport ≥ 1024px: on the first open of an ISO week (Mon–Sun, local time) with no backup, a full-screen "Backup semanal" (a click is needed anyway for Google's consent popup); "Agora não" lasts for the session (sessionStorage) and leaves a banner on Início; below 1024px there is no prompt and no banner, and the card in Mais is the way. Any failure (popup blocked, consent denied, network, Drive error, 30 s timeout) shows a pt-BR message and "Baixar no aparelho". The table list, file shape and validation live in `src/domain/backup.ts`, shared by the scripts and the app; `SCHEMA_VERSION` there must equal the latest migration (a test fails otherwise).
- Alternatives (in-app): a server job or Edge Function with the secret key — the key would live on a hosted service (ADR-011); a full Drive scope — access to the user's whole Drive for one folder; prompting on phones — the Google popup and a long export are poor on a phone, and a phone may be offline or lent.
- Consequence (in-app): Google Cloud setup is manual (OAuth client, authorized JavaScript origins `http://127.0.0.1:5173` and, after deploy, `https://pjepf.com.br`); without the client id the Drive button reports it and the download still works. A file made in the browser and one made by the script are restored the same way. Both users may make backups; the last one counts for the household.

## ADR-035 — App name PJ&PF
- Date: 2026-12-09
- Context: "Finanças" was a working name. The app's difference is the link between the business (PJ) and the person (PF): income through a CNPJ, owner's salary, profit distribution, personal budget.
- Decision: the app is called "PJ&PF" (read "PJ e PF"), tagline "Da empresa para o seu bolso.", domain pjepf.com.br, repository github.com/elrafapc/pjepf, package name `pjepf`. Positioning: personal finance for people who earn through a CNPJ. Trademark: PJ and PF are descriptive terms, so protection is likely only as a mixed mark (name + logo), not the name alone.
- Alternatives: keeping "Finanças": generic, not registrable, no domain identity.
- Consequence: docs and UI use the new name; earlier ADRs keep "Finanças" as history. The design system in `design/tokens.json` keeps its internal name.

## ADR-036 — Início: what "Falta pagar" and "Não identificado" count
- Date: 2026-12-09
- Context: T17 puts the month on one read-only screen. Plan items have no due day, so "next unpaid by due date" can't order them; "unidentified" had no definition across accounts.
- Decision: rules in `src/domain/overview.ts`; the budget and projection come from `buildMonthPlan`, which Mês → Plano uses too. Falta pagar = pending fixed and other outflows plus what is left on the card statements due in the month (the projection's "Saídas a pagar"); statements come first by due date, then plan items in the month's order. Não identificado = the signed sum of checking adjustments dated in the month and card adjustments on the statements due in it (Conta PJ left out); highlighted when its absolute value is above 5% of the envelope, hidden when the sum is zero.
- Alternatives: a due day on recurring items: a migration and form change outside T17.
- Consequence: a bill due tomorrow can be listed after one due later, or not among the first 3, until items get a due day. Opposite adjustments in the same month cancel out.

## ADR-037 — A separate chart palette, used only in charts
- Date: 2026-12-09
- Context: Início v2 draws a donut, bars and per-card marks that need to tell several series apart. The UI colors carry meaning (`pine` = action, `brass` = look soon, `clay` = problem, DESIGN.md), so reusing them as series colors would make an ordinary slice read as a warning.
- Decision: six tokens `chart-1`…`chart-6` in `design/tokens.json` (blue, pine, plum, amber, rose, gray), light and dark values, each ≥ 3:1 against `surface-raised` (tested). They are used only in charts: slices, bars, legend and card marks; never for text, controls or status. Every series also has its name and value in text. Charts are inline SVG with no library.
- Alternatives: shades of `pine` only — five slices become indistinguishable; a chart library — a dependency for four small drawings.
- Consequence: a seventh series reuses a color; the label still identifies it.

## ADR-038 — Início v2: layout, due days and what each block counts
- Date: 2026-12-09
- Context: the first Início (T17, ADR-036) was one long column of cards. The approved mockup uses the width of a computer and asks "where did the money go" and "what is due when".
- Decision: from 1024px (the breakpoint the weekly backup already uses) the shell shows a top bar instead of the bottom nav, and Início is a 12-column grid; screens fill the bar's month and balance slots through `useHeaderSlots`, so `src/ui` still never reads data. This replaces T23's side nav. Recurring items and one-off entries get an optional `due_day` (1–31, migration 0010); a day past the month's end means its last day; items without one sort last as "Sem data". "Para onde foi o dinheiro" classifies the month's negative checking transactions by date: a transfer whose other leg is on a card statement = Pagamento de fatura, any other transfer = Para caixinhas, an expense with a month entry = its item's budget group, a categorized expense = Dia a dia, a negative adjustment = Não identificado. A card's "current statement" is the one taking purchases today (as Contas), or on the last day of a past month. Renda pessoal "a receber" = owner's salary pending + max(0, planned net profit − distributed), never business revenue. Supersedes ADR-036's ordering of Falta pagar; its "Não identificado" definition stands.
- Alternatives: a global month shared by every screen so the top bar always has a picker — a refactor of Mês; sorting by a due date typed each month — one more thing to fill in.
- Consequence: only Início puts a month picker in the top bar. The due day is set when an item is created; changing it on an existing item is not in the app yet.

## ADR-039 — Início shows spending by category, not checking outflows
- Date: 2026-12-09
- Context: "Para onde foi o dinheiro" split what left the checking account by motive (ADR-038), so statement payments and fixed bills took most of the ring and nothing said what the money was spent on.
- Decision: supersedes ADR-038's donut. Rules in `src/domain/reports.ts`: spending = categorized expenses only, in one of three views: "Dia a dia" (default; daily expenses, ADR-020, by competence month), "Cartões" (purchase installments by statement month, ADR-008, archived cards included) and "Tudo". The top 6 categories are named; the rest are "Outras". Fixed bills, statement payments, transfers, adjustments and pre-loaded statements never count.
- Alternatives: keeping both donuts: two similar rings answering different questions on one screen.
- Consequence: the Cartões view shows less than the statement total when part of it is pre-loaded or unidentified. Balances, projection and budget are unchanged.
