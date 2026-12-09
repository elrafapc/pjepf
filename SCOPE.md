# Scope — Finanças (working name)

## Problem
Replace a household's monthly finance spreadsheet with a mobile-first web app that records, plans and shows where the money goes.

## Success metric (by Jun/2027; baseline = Jul–Dec/2026 monthly average, computed from imported history)
- Primary: card statements −80% vs baseline
- Guardrail: cards + daily spending −50% vs baseline (spending moved from card to debit does not count as a cut)
- Secondary: savings ≥ 15% of personal income for 3 consecutive months; "unidentified" ≤ 5% of the daily envelope
- Real amounts never written in the repo: the app computes and shows them

## MVP (must exist)
- [ ] Invite-only login; one household with 2 users sharing the same view
- [ ] Income: business source (gross revenue − business costs = net profit; owner's salary flagged) or salary; other recurring/one-off personal income
- [ ] Recurrence: default amount, single-month override, change "from month X on", optional end, one-off items, paid/received status
- [ ] Checking account: receives personal income; computed balance; weekly reconciliation (real balance − recorded = "unidentified")
- [ ] Savings boxes (Emergency fund, Surplus...): opening balance, bank, goal, deposit, yield; withdrawal only with a mandatory reason, highlighted
- [ ] Credit cards: one-time or installment purchase spreads across future statements; existing statements pre-loaded; reconciliation with the real statement
- [ ] Outflows from checking: fixed expenses, card payments, daily spending (logged one by one, with category), other outflows, contributions (e.g. tithe, offerings, donations)
- [ ] Default categories (based on the "Analise Cartão" sheet), editable; shared by daily spending and cards
- [ ] Optional percentage-based items: any recurring item can be a fixed amount or a % of a base computed each month (business costs: gross revenue; personal outflows: net profit or personal income), e.g. a tithe of 10% of personal income or a business tax of 6% of revenue; skip a single month; change the % from a month on
- [ ] Percentage budget (Fixed, Cards, Daily, Contributions, Savings, Other; Contributions shown only when it has items; global default + monthly override): allocated, planned, paid, leftover; overspend alert; month close suggests moving leftover to a savings box
- [ ] Non-card debts: monthly outstanding balance, linked payments, evolution
- [ ] Monthly dashboard with success-metric progress, yearly view (months × groups), spending by category
- [ ] Import 2024–2026 history from NEW_FINANCE_SHEET.xlsx (3 layouts) + 2027 future card statements

## Out of scope (for now)
- Bank integration (Open Finance, read-only) → later; checking account becomes a mirror of the bank
- Importing detailed card statements
- Investments (BTC, apartment costs sheet) and 2027 projections
- Public sign-up, multiple households, billing
- Native app (PWA/Capacitor later)

## Constraints
- Stack: Vite + React + TS + Vitest; Supabase (Auth, Postgres, RLS); Vercel (*.vercel.app for now)
- UI in pt-BR, BRL currency (R$ 1.234,56), mobile-first; code and docs in English
- Cost: free tiers

## Definition of done
- Dec/2026 in the app matches the spreadsheet (revenue, costs, fixed, cards), with contributions and budget under the new rules
- A 3-installment purchase shows up on the next 3 statements (test)
- Logging a daily expense on the phone takes at most 3 taps after opening the app
- Editing one month never changes another (automated test)
- Savings box balance is never typed in: only transactions

## Risks and open questions
- Spreadsheet with overwritten formulas and a different layout each year → label-based parser outputs a CSV for review before loading
- History: savings imported as monthly balance (adjustment), old items "uncategorized"
- Missing entries → account and statement reconciliation expose the "unidentified" amount
- Sensitive data → RLS policies with tests; personal data never committed
