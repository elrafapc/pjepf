# Screens — Finanças

Mobile-first (390px reference). Desktop: same structure, side nav instead of bottom nav, cards in a 2-column grid. All screens use `AppShell` and the UI kit in @design/DESIGN.md. UI copy in pt-BR.

## 0. Login
Email, password, "Entrar". No sign-up link.

## 1. Início (home, `/`)
`MonthPicker` on top, then cards in this order:
1. Renda pessoal — `StatCard`; hint "R$ X a receber · <fonte>" in `brass` when revenue is pending
2. Conta corrente — balance + "Conferir saldo" link; envelope `ProgressBar` "Dia a dia: R$ gasto de R$ envelope" + "R$ X restantes · N dias até o fim do mês"
3. Falta pagar — total + next 3 unpaid items (`ItemRow` compact: dot, name, "Fixa · dia 10", amount) + "Ver os N itens do mês" → Mês
4. Planejamento — one `ProgressBar` per group ("Fixos · 28%"), value = planned/allocated; overspend shows "▲ R$ X" in `clay`
5. Metas — each goal: name, "meta −80% · atual −81%", `Badge` "✓ No caminho" (ok) or "▲ Fora" (alert)
6. Saldo econômico — plain bordered card, amount right
Approved mockup: canvas "Finanças — Telas", artboard Início.

## 2. Mês (`/mes`)
`MonthPicker`, then a 4-tab segmented control: Entradas · Saídas · Cartões · Plano.
- Entradas: pine summary card (Saldo final | Renda pessoal), then two labeled blocks:
  - **CNPJ** — Receitas do CNPJ, Custos do CNPJ (pró-labore flagged), Distribuição de lucro (net profit, round "Recebido" checkbox, amount not editable; shown when net profit > 0 or already received)
  - **Pessoa física** — Entradas pessoais (e.g. reimbursements); they go into the checking account and do NOT count in net profit, tithe base or budget base
  Each group is a `Card` with an `InfoTip` next to its title, total, `ItemRow`s (badge Recorrente/Avulso/Estimado, caption "até mmm/aaaa" when it ends, round paid checkbox) and "+ Adicionar", which opens `ItemFormSheet` (never an inline form)
  Help texts (InfoTip): Receitas do CNPJ "O que a empresa fatura no mês."; Custos do CNPJ "Tudo que a empresa paga, incluindo o pró-labore."; Entradas pessoais "Dinheiro que cai direto na sua conta, fora da empresa (ex.: reembolsos). Não entra no dízimo nem no planejamento."; Saldo final "Receitas − custos do CNPJ. É o lucro que vai para a sua conta."; Renda pessoal "Pró-labore + saldo final. Base do dízimo e do planejamento."
- Saídas: Fixas and Outras saídas, same pattern, planned and paid totals
- Cartões: one card per card with the statement due this month, "Informar fatura real", "Pagar fatura"
- Plano: table of the 6 groups (destinado · previsto · pago · sobra), dízimo/oferta block ("Mês sem dízimo" switch, oferta field), "Fechar mês" button at the end
Tapping an amount opens `EditAmountSheet`.

## 3. "+ Gasto" (bottom sheet from `FabGasto`, any screen)
Title "Novo gasto" + "Cancelar"; big amount (40px) with "hoje · débito na conta corrente"; category `Chip`s (most used first); "Pago com" Débito | each card (card shows Parcelas 1x 2x 3x 6x and the per-installment value in the subtitle); optional description; numeric keypad (1–9, 00, 0, ⌫); "Salvar gasto". Target: ≤ 3 taps.

## 4. Contas (`/contas`)
- Conta corrente: balance, "Conferir saldo" (enter real balance → adjustment "não identificado"), month statement
- Caixinhas: card each (name, bank, balance, goal `ProgressBar`); detail: movements, Depositar · Rendimento · Resgatar (reason required, shown in `clay`)
- Cartões: card each (current statement, closing/due days); detail: upcoming statements timeline with committed installments, purchases (tap → edit or delete the whole purchase), "Informar fatura real", "Pagar fatura"; "Editar cartão" (name, bank, days; "Excluir" archives a card with history); "Faturas já existentes": one pre-loaded amount per month (month picker + amount), shown in the statement as "Parcelas anteriores" and summed into it

## 5. Relatórios (`/relatorios`)
Tabs: Ano (months × groups table, expandable rows, total, average; table scrolls horizontally inside its box) · Categorias (bars per category, top 5, vs previous month and average) · Metas (evolution since the Jul–Dec/2026 baseline).

## 6. Mais (`/mais`)
Dívidas (list + detail with balance chart, "Atualizar saldo do mês", payments) · Categorias · Planejamento padrão (6 %, sum = 100) · Configurações do lar (tithe base, envelope, members) · Sair.

## 7. Fechamento do mês (sheet)
Economic balance, still unpaid, "Mover R$ X para caixinha?" → pick a savings box → confirm / "Depois".

## States
Empty ("Nenhuma caixinha ainda" + create button), loading (skeleton rows), alerts (overspend, high unidentified, withdrawal), paid vs pending never by color alone.
