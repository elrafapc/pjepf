# Screens — PJ&PF

Mobile-first (390px reference). Desktop (≥ 1024px): a top header nav replaces the bottom nav and the "+ Gasto" button moves into it. All screens use `AppShell` and the UI kit in @design/DESIGN.md. UI copy in pt-BR.

## Header (every protected screen)
Below 1024px: bell and eye toggle on top, bottom nav, floating "+ Gasto". From 1024px: one top bar with the logo "PJ&PF", the month picker (Início), the nav links (current one on `pine-soft`), the "Saldo econômico" pill (Início), "Ajuda" (help icon + label, opens `/ajuda` in a new tab), "Enviar sugestão" (message icon + label, opens the sheet in §9), the bell, the eye toggle and "+ Gasto" (§3), the only way to log spending, card purchases included. Tapping any nav item, in either bar, scrolls the page to the top, including the current one.

`AppShell` header, eye toggle: eye toggle (icon button, 44px, `aria-label` "Ocultar valores" / "Mostrar valores", `aria-pressed`). On: every amount shows "R$ •••••" (through `Money`); inputs being edited stay visible. Saved per device. Session ends after 15 min idle or 15 min with the tab hidden → Login (ADR-028).

## Pendências (every protected screen, ADR-053)
Bell (`NotificationBell`, 44px, `aria-label` "Pendências" / "Pendências: N itens") with a `brass` count badge, hidden at 0. From 1024px it opens a 360px popover under it (Esc or a click outside closes); below, a `BottomSheet`. Title "Pendências"; empty: "✓ Nenhuma pendência.".

One row per open item: title, a short text, secondary primary action ("Fazer agora" / "Ir para…", closes the panel), ghost "Lembrar em 1 semana" (hides it for 7 days, per user; an item that counts things, "N mensagens novas" and "N convites pendentes", comes back as soon as there are more of them) and, for first steps only, ghost "Não mostrar mais". In order:

| Item | Open while | Action |
|---|---|---|
| "Seu acesso termina em N dias" (ADR-054) | the household's access ends within 7 days | "Solicitar renovação" → `/renovacao` |
| "N mensagens novas" (admins only, ADR-055) | there are messages with status Nova | "Ver mensagens" → `/admin#mensagens` |
| "Fazer o backup da semana" (≥ 1024px only) | the household is at least 7 days old and this week has no backup | "Fazer agora" → full-screen "Backup semanal": "Fazer backup no Google Drive" · "Baixar no aparelho" · "Cancelar" |
| "A sugestão da reserva subiu/caiu x%" (ADR-056) | the suggestion differs ≥ 10% from the last one seen, 30 days or more ago; text: "De R$ A para R$ B, porque seu custo mensal subiu x%" (or "porque os meses para cobrir passaram de N para M") + whether the goal was updated | "Ver sugestão" → Contas → sheet "Fundo de emergência" (opening it clears the item) |
| "Atualize o saldo das suas caixinhas" (ADR-056) | a savings box without "não rende" has no balance update or yield in the last 7 days; one item naming them all, stalest first | "Atualizar saldo" → Contas → "Registrar valor" of the stalest box, on "Atualizar saldo" |
| "Convite pendente" / "N convites pendentes" (ADR-057) | an invite into the household, made by this user, is unused 7 days later; one item naming the e-mails; gone once used or cancelled | "Ver convites" → `/mais/membros` |
| "Montar meu plano" | the onboarding was skipped | "Ir para as boas-vindas" → `/boas-vindas` |
| "Informar o saldo da conta corrente" | balance never informed | "Ir para Contas" → "Conferir saldo" |
| "Cadastrar seus cartões" | no card | "Ir para Contas" → "Novo cartão" |
| "Lançar as despesas fixas" | no fixed expense | "Ir para Saídas" → "Nova despesa fixa" |
| "Criar uma caixinha" | no savings box | "Ir para Contas" → "Nova caixinha" |
| "Lançar o primeiro gasto" | no Dia a dia expense | "Fazer agora" → "+ Gasto" |
| "Assistir ao vídeo de 2 minutos" | only with `VITE_INTRO_VIDEO_URL`, until opened | "Fazer agora" (new tab) |

A user without a household has no first steps, suggestion or yield item. Each source declares its interval, dedupe key, snooze and actions in `NOTICE_SOURCES`; a new item needs an interval and a snooze.

## New version (every screen, ADR-052)
When a newer deploy exists (checked every 5 min and when the window gets focus), a floating `pine-soft` banner "Nova versão disponível · Recarregar" sits above the bottom nav and "+ Gasto" (bottom center from 1024px). The page reloads only when "Recarregar" is tapped; an open sheet covers the banner.

## Breadcrumb (every screen and sheet)
Top of every screen inside the `AppShell`, of `/ajuda`, and of `/boas-vindas` for a household that skipped it (not on the forced first run; Login, Criar conta, the password pages and the expired screen have none): the route's hierarchy, "Início › Mês › Plano", every part a link (44px). Card and debt screens end with their name. Every sheet starts with the screen's trail plus its own name ("Início › Mês › Plano › Ajustar"); following a part closes the sheet. In "+ Gasto" it stays on one line and scrolls sideways. When a hint or an item of "Pendências" took the user to another screen, "← Voltar para <Início|Mês|Contas>" comes first.

## Hints (ADR-051)
`Hint`: a short sentence, one secondary button that deep-links to the fix, and × ("Dispensar dica: …"). Dismissed per user. Never blocks; at most one per block; not shown in a closed month's tabs.

| Hint (button) | Shows when | Opens | Where |
|---|---|---|---|
| "Informe o saldo" | no conta corrente, or its balance never informed | Contas → "Conferir saldo" (or new account) | Início Conta corrente card; Mês → Entradas; Contas |
| "Cadastre o seu" ("Ainda não há cartões…") | no card | Contas → "Novo cartão" | Início Cartões; Mês → Cartões; Contas |
| "Lance sua fatura" | cards, none with any entry | card detail → pre-loaded statement sheet | same three |
| "Crie uma caixinha" | no savings box | Contas → "Nova caixinha" | Início Caixinhas; Contas |
| "Adicionar despesa fixa" | no fixed expense | Mês → Saídas → "Nova despesa fixa" | Início A pagar; Mês → Saídas |
| "Ajustar este mês" ("Esse plano padrão não está bom para você? Crie o seu.") | defaults still equal the onboarding's 50-30-20 suggestion and the month has no values of its own | Mês → Plano → "Ajustar este mês" | Início Planejamento; Mês → Plano |

Where a block has an empty state (no account, card or box), the hint replaces it; once dismissed, the empty state is back. Links open sheets through `?abrir=saldo|cartao|caixinha|fixa|ajustar|fatura|gasto`.

## 0. Login
Email, password, "Entrar". Below the form, a small link "Esqueci minha senha" (→ `/esqueci-senha`, §0c), then "Criar conta" (→ `/cadastro`) · "Como funciona" (help page, §8). An unconfirmed email: "Confirme seu e-mail antes de entrar. …".

## 0a. Criar conta (`/cadastro`)
Public, without the `AppShell`; a signed-in user goes to Início. Invite-only (ADR-048, ADR-049). Title "Criar conta", then a segmented control (`Tabs`) "Tenho um código de convite" (default) · "Solicitar acesso".

**Tenho um código de convite**: the line "O cadastro é só com convite. Use o código que você recebeu.", `Field`s: E-mail, Senha (help "Pelo menos 8 caracteres."), Confirmar senha, Código de convite (any case, spaces ignored); one primary "Criar conta". Checked before sending: "A senha precisa ter pelo menos 8 caracteres.", "As senhas não são iguais.". From Supabase: "Código de convite inválido ou já usado.", "Este e-mail já tem uma conta. Entre pelo login.", "Senha fraca. …", "E-mail inválido.", "Cadastros estão fechados no momento." (`signup_disabled`), "Muitos cadastros agora. Tente de novo em alguns minutos." (`over_email_send_rate_limit`), "Muitas tentativas. …", else "Não foi possível criar a conta. Tente novamente." (the unmapped error is logged to the console with its code). Success replaces the form: "Confira seu e-mail para confirmar a conta", "Enviamos um link para <e-mail>. …" and "Ir para o login". Links "Já tenho conta" · "Como funciona".

**Solicitar acesso** (ADR-049): the line "Ainda não tem um convite? Peça acesso com o código geral que você recebeu.", `Field`s Nome, E-mail, Código geral (any case, spaces ignored), Mensagem (opcional) (textarea, 500 characters max, help "N de 500 caracteres."); primary "Enviar pedido". Errors: "Código geral inválido ou pedidos fechados no momento." (one message for both, no hint), "Há muitos pedidos aguardando resposta. Tente de novo mais tarde.", "Confira o nome e o e-mail.", else "Não foi possível enviar o pedido. Tente novamente.". Success replaces the form: "Pedido enviado", "Se o pedido for aprovado, você recebe um código de convite para criar a conta com o e-mail <e-mail>. …" and "Ir para o login".

## 0c. Esqueci minha senha (`/esqueci-senha`) and Criar nova senha (`/redefinir-senha`)
Public, without the `AppShell` (ADR-054). `/esqueci-senha` (a signed-in user goes to Início): title "Esqueci minha senha", "Informe o e-mail da sua conta. …", `Field` E-mail, primary "Enviar link". Success replaces the form: "Confira seu e-mail", "Se houver uma conta com <e-mail>, enviamos um link …" (the same answer whether the email exists or not). Errors: "Muitas tentativas. …", else "Não foi possível enviar o link. Tente novamente.". Link "Voltar ao login".

`/redefinir-senha` is where the email's link lands. While the link is read: "Conferindo o link…"; the tokens are then removed from the address. A good link (or a signed-in user with no link): title "Criar nova senha", `Field`s "Nova senha" (help "Pelo menos 8 caracteres.") and "Confirmar nova senha", primary "Salvar e entrar", which lands on Início signed in. Checked before sending: "A senha precisa ter pelo menos 8 caracteres.", "As senhas não são iguais."; from Supabase: "A nova senha precisa ser diferente da atual.", "Senha fraca. …", "O link expirou. …". A used, expired or missing link: "Link inválido ou expirado", "… Peça outro." with "Pedir outro link" (→ `/esqueci-senha`) · "Voltar ao login".

## 0d. Acesso terminou (any protected route, ADR-054)
When the household's access has ended, every protected route shows this screen instead of the `AppShell` (an admin can still open `/admin`). One column, like Criar conta. Title "Seu acesso terminou em dd/mm"; "Seus dados continuam guardados. …"; secondary "Baixar meus dados" (the backup download; "Preparando o arquivo…", then "✓ Arquivo salvo: <arquivo>"); heading "Renovação", textarea "Mensagem (opcional)" (500 max) and primary "Solicitar renovação", which becomes the box "✓ Pedido enviado" (`pine-soft`, `pine` border); "Abrir o Admin" for admins; ghost "Enviar sugestão" (§9); ghost "Sair".

**Renovar acesso** (`/renovacao`, inside the `AppShell`, from "Pendências"): title "Renovar acesso"; "Seu acesso termina em dd/mm/aaaa, daqui a N dias." and, in the last 7 days, the same message field and "Solicitar renovação"; earlier: "Você pode pedir a renovação na última semana antes do fim."; without an expiry: "Seu acesso não tem data para terminar."

## 0b. Boas-vindas (`/boas-vindas`)
Onboarding (ADR-050). Protected, without the `AppShell`; one column, max-width 480px. After login, the founder (first member) of a household with `onboarding_done = false` is sent here from any protected route; members who joined an existing household and users without a household never are. A household already set up (and not skipped) goes to Início.

Six steps, one per screen: progress dots (`pine`, filled up to the current step; "Passo N de 6" for screen readers), the question as `.t-title`, the fields, primary "Continuar", ghost "Voltar" (from step 2) and ghost "Pular" (every step = the suggestion, same as "Não sei"). Step 1 also has a secondary "Fazer depois" with the help "Você pode montar o plano depois, pelo sino de pendências.": it saves the name, keeps the zeroed plan, marks the household done and skipped, and lands on Início.
1. "Como quer ser chamado?": `Field` "Seu nome" (saved as the member's display name).
2. "Como você recebe?": three large radio options "Salário (CLT)" · "Empresa (CNPJ)" · "Os dois", each with a one-line caption; "Continuar" disabled until one is chosen.
3. "Quanto você recebe?": CLT → `AmountInput` "Salário líquido por mês"; CNPJ → "Faturamento médio do CNPJ por mês", "Custos e impostos do CNPJ por mês (opcional)", "Quanto você tira para você por mês" (prefilled with faturamento − custos until typed; help "Vira o seu pró-labore…"); both → both blocks. A live box "Sua renda pessoal R$ X" = salário + faturamento − custos (the app's rule, ADR-031), with a caption per profile. "Continuar" disabled at R$ 0,00.
4. "Quanto vai para gastos fixos?": examples in the intro; `AmountInput` "Gastos fixos por mês (média)"; help "Se não souber, usamos 50% da sua renda: R$ X."; secondary "Não sei".
5. "E os gastos do dia a dia?": "Dia a dia por mês (média)" + optional "Quanto vai para a fatura do cartão, em média? (opcional)"; "Não sei" = 30% of the income, all in Dia a dia.
6. "Quanto você quer guardar?": segmented "R$" | "%", the amount or a percent field (with "= R$ X"); "Não sei" = 20% of the income, or what is left if less.

Skipping step 2 or 3 (no income) ends right away like "Fazer depois".

**Seu plano** (after step 6): "Para uma renda pessoal de R$ X por mês."; a list Fixos · Cartões · Dia a dia · Poupança · Outros, each with `Money` and its % (two decimals); "O que sobra vai para Outros (R$ X), para o plano fechar na sua renda." or, when the groups pass the income, `clay` "▲ O plano passa da sua renda em R$ X. Ajuste os valores." (and "Começar" disabled). Block "Regra 50-30-20": one line per part "você 52,00% · regra 50%" (Fixos; Dia a dia + Cartões; Poupança), neutral notes "● Seus fixos passam de 50% da renda." / "● Você está guardando menos de 20% da renda.", link "Entenda a regra 50-30-20" (InfoMoney, new tab). Primary "Começar", secondary "Ajustar" (shows an `AmountInput` per group above the list, Outros stays the remainder; the button reads "Pronto" while open), ghost "Voltar". "Começar" saves everything in one call and lands on Início.

## 1. Início (home, `/`)
Approved mockup: canvas "Finanças — Telas", artboard "Início — computador (v2)". Every number is the one Mês and Contas show for the same month. No banner or first-steps card on top: both live in "Pendências".

**Month and economic balance**: from 1024px both live in the top bar. Below it, the `MonthPicker` is first, the pill sits under it. Pill: "Saldo econômico" + `pine` "▲ R$ X" when ≥ 0, `clay` "▼ R$ X" when negative. Its ⓘ opens "Por que seu saldo está assim" (below). Before the household's first month with data, the pill and Planejamento say "Sem dados neste mês" (ADR-045).

**Layout**: from 1024px a 12-column grid, max-width 1360px, gap 20px (span in brackets). Below, the same blocks stacked in the same order.

1. **Conta corrente** [5], dark card (`ink` background, `surface` text): "Conta corrente · <bank>", "Conferir saldo" → Contas; balance; "Projeção no fim do mês: R$ X" → Mês → Plano ("▲ Vai faltar" when negative); `Sparkline` of the daily running balance (up to today; the whole month when past; none for a future month); envelope bar "Dia a dia · R$ gasto de R$ envelope" + "R$ X restantes · N dias até o fim do mês" (or "▲ Passou R$ X do envelope"); below it the weekly pace (see "Ritmo semanal")
2. **Para onde foi o dinheiro** [7]: spending by category in the month (ADR-039), segmented control "Dia a dia" (default: debit/Pix daily expenses) · "Cartões" (card purchases, each installment in its statement month) · "Tudo". `Donut` with the total in the center ("Gastos"), legend with name, % and R$: the top 6 categories + "Demais categorias (N)" (the other N, warm neutral `chart-rest`). That legend row is a button (`aria-expanded`) that lists the grouped categories with % and R$ under it. A category named "Outros" is never grouped: it takes one of the 6 places. Fixed bills, statement payments, transfers, adjustments and pre-loaded statements never count. Empty: "Nenhum gasto lançado neste mês"
3. **A pagar** [7]: header "R$ X · N itens" (`clay` when something is late). One row per unpaid fixed expense, other outflow and card statement due in the month, by due day: `DueDate` chip, name, kind ("Fixa", "Outra saída", "Fatura do cartão"), status "Atrasado" (`clay`), "Vence hoje" or "Vence em N dias" (`brass`); items without a due day come last as "Sem data". Link "Ver no Mês" → Saídas
4. **A receber** [5]: header "Para você R$ X" = salário and pró-labore not yet received + saldo final not yet distributed (never business revenue). Rows: pending business revenue ("Receita do CNPJ → Conta PJ"), pending pró-labore and pending salário ("Salário → Conta corrente", mark "PF"). Box "Conta PJ · disponível para distribuir" with "Distribuir", which opens the distribution sheet (a closed month links to Entradas instead)
5. **Cartões** [12]: 3-column grid, one tile per active card: color mark (the card's color), name, the statement due in the selected month (ADR-045), status badge Aberta / Fechada / Paga / "Sem registro" (nothing recorded: R$ 0,00, never another statement), "Fatura do mês · vence dd/mm" + total, `MiniBars` of that statement and the 5 after it (same scale on every card). Last tile: "Comprometido nos próximos 6 meses" = what is left to pay on those statements, all cards. Tile → card detail; "Ver todas as faturas" → Contas
6. **Planejamento** [7]: "barra = pago · traço = previsto · fim = destinado". Per budget group a `PlanBar`, "32,0% (padrão 30,6%)" under the name, and on the right "sobra R$ X" (Dia a dia: allocated − spent), "a transferir R$ X" (Poupança) or "—". `brass` "▲ faltam R$ X" only when planned > allocated; `clay` "▲ passou R$ X" when paid > allocated
7. **Caixinhas** [5]: each box: name, balance, goal bar. Below it **Não identificado no mês**: the month's reconciliation adjustments (checking "Conferir saldo" and card "Informar fatura real" only; pre-loaded statements never count), `brass` card when above 5% of the envelope, hidden when zero
(T22 goals will go at the end.)

A missing Conta PJ, conta corrente, card or caixinha shows one line with a link to Contas.

### Por que seu saldo está assim (sheet)
From the ⓘ of the "Saldo econômico" pill (ADR-044). One line: "Renda pessoal − tudo previsto no mês". Then the top 3 drivers, largest R$ impact first:
- a group whose previsto passes its destinado: "▲ Cartões: planejado 12,6%, previsto 40,0% (+R$ X)"
- Poupança destinado below its default: "▲ Poupança: meta 35,2%, destinado 8,0% (−R$ X)"

None: "✓ Nenhum grupo passa do planejado e a poupança não está abaixo da meta." No personal income: "Sem renda pessoal prevista neste mês." Primary "Ver plano do mês" → Mês → Plano of the selected month.

### Projeção do fim do mês (card)
At the top of Mês → Plano (Início shows its result in the Conta corrente card). Cash-based: what the checking account should hold on the last day of the month (ADR-025). For the selected month:
- Saldo atual da conta corrente — checking balance now
- \+ Entradas a receber — income not yet in checking this month: pró-labore not yet paid, entradas pessoais not yet received, and the saldo final previsto not yet distributed (never below 0, ADR-031)
- − Saídas a pagar — outflows not yet paid: fixas, outras saídas, faturas de cartão com vencimento no mês (what is left to pay)
- − Dia a dia restante — daily envelope remaining (0 when the envelope is already spent)
- − Poupança a transferir — planned savings not yet transferred to a caixinha
- = Saldo projetado no fim do mês — `.t-amount-xl`, right-aligned below the 5-line breakdown

Each line: label `.t-body` left, signed amount `.num` right. Positive result in `ink`; negative result in `clay` with "▲ Vai faltar R$ X" (sign + text, never color alone). `InfoTip`: "Quanto deve sobrar na conta corrente no fim do mês, se tudo o que falta entrar e sair acontecer como planejado."

### Ritmo semanal (in the Conta corrente card)
Under the Dia a dia envelope, from the same envelope (ADR-047). Weeks are Monday–Sunday clipped to the month; only "À vista" (debit/Pix) Dia a dia expenses count.
- Current month: "Esta semana (07–13/12): R$ gasto de R$ limite", a thin (4px) bar, and the status "✓ Dentro do ritmo" or "▲ Acima do ritmo em R$ X" (`clay`; sign and text, never color alone). "Ver semanas" opens the sheet "Semanas do mês": the note "Conta só débito e Pix. Compras no cartão não entram." and one row per week (dates, "R$ gasto de R$ limite", status).
- Past or future month: no "Esta semana" and no button; the same week list sits in the card.

The envelope line above keeps showing what is left in the month. While Dia a dia's envelope is R$ 0,00 (a new household) the weekly pace is hidden.

## 2. Mês (`/mes`)
`MonthPicker` with the month's state beside it, then a 4-tab segmented control: Entradas · Saídas · Cartões · Plano. Every month is open by default and editing it asks nothing; open months show a secondary "Fechar mês" (§7), closed ones a "Fechado" `Badge` + "Reabrir mês". In a closed month every edit, add, delete and toggle in the tabs is blocked: tapping one opens a sheet "Mês fechado. Reabra para editar." with "Reabrir mês". Help (ⓘ) and links still work.

**Account colors** (ADR-041): Entradas takes the Conta PJ's color, Saídas the conta corrente's, Cartões is neutral (each card tile in its card's color), Plano is `pine`. The selected tab has a colored border + underline and a soft tint; the tab content starts with a 4px strip and a sticky caption: "Lançando na <Conta> · <Banco>" (Entradas, Saídas), "Lançando nos cartões", "Planejamento do mês". `ItemFormSheet` and `EditAmountSheet` start with the same strip and a caption of where the money moves, in that account's color: "Receita do CNPJ · entra na Conta PJ", "Custo do CNPJ · sai da Conta PJ", "Pró-labore · sai da Conta PJ e entra na Conta corrente", "Entrada pessoal · entra na Conta corrente", "Despesa fixa · sai da Conta corrente", "Outra saída · sai da Conta corrente".

- Entradas: summary card (`surface-raised`): top row the current balances "Conta PJ" · "Conta corrente" side by side; bottom row "Saldo final previsto" · "Renda pessoal" · "Já distribuído no mês" (pró-labore paid + profit distributions + any other Conta PJ → conta corrente transfer of the month), each with an `InfoTip`. Then two labeled blocks:
  - **CNPJ** — Receitas do CNPJ (received = enters the Conta PJ), Custos do CNPJ (paid = leaves the Conta PJ; pró-labore flagged, paid = moves Conta PJ → conta corrente), Distribuições de lucro (ADR-031): the month's distributions (date, amount; tap → sheet to edit amount and date or "Excluir" with confirmation) and a secondary "Registrar distribuição" button opening a sheet with the amount prefilled with min(Saldo da Conta PJ, saldo final previsto − já distribuído), editable, and the date (today by default); several per month allowed; more than the Saldo da Conta PJ is refused. Without a Conta PJ, the card says "Cadastre a Conta PJ em Contas para registrar distribuições." and marking a CNPJ item fails with the same pointer
  - **Pessoa física** — Entradas pessoais (salary, reimbursements); they go into the checking account. Only a salary ("É salário" in `ItemFormSheet`, caption "Salário", ADR-050) counts in personal income (base of % items and of the budget); the others do NOT count in net profit, personal income or budget base
  Each group is a `Card` with an `InfoTip` next to its title, total, `ItemRow`s (badge Recorrente/Avulso/Estimado, caption "até mmm/aaaa" when it ends, round paid checkbox) and "+ Adicionar", which opens `ItemFormSheet` (never an inline form). A percent item (ADR-026) shows the caption "6% da receita do CNPJ" / "10% da renda pessoal" / "10% do lucro do CNPJ", or "Pulado este mês" when skipped
  Help texts (InfoTip): Receitas do CNPJ "O que a empresa fatura no mês."; Custos do CNPJ "Tudo que a empresa paga, incluindo o pró-labore."; Entradas pessoais "Dinheiro que cai direto na sua conta, fora da empresa: salário, reembolsos. Só o salário entra no planejamento e nos itens em % da renda."; Saldo final previsto "Receitas − custos do mês."; Já distribuído no mês "Tudo o que saiu da Conta PJ para a conta corrente neste mês: pró-labore pago e distribuições de lucro."; Conta PJ "Dinheiro que está na empresa agora. É o máximo que dá para distribuir."; Conta corrente "Saldo atual da sua conta corrente."; Renda pessoal "Salário + pró-labore + saldo final. Base do planejamento e dos itens em % da renda."
- Saídas: Fixas and Outras saídas, same pattern, planned and paid totals. Each item belongs to a budget group (ADR-030): `ItemFormSheet` has a "Grupo do plano" select (default Fixos for Fixas, Outros for Outras saídas); a row in a group other than its card's default shows the group name in its caption. Business costs may be % of Receita do CNPJ; personal outflows % of Lucro do CNPJ or Renda pessoal
- Cartões: one card per card with the statement due this month ("Fatura do mês · vence dd/mm", badge "Sem registro" when nothing is recorded on it, ADR-045), "Informar fatura real", "Pagar fatura" and "Ver compras" (purchases are logged in "+ Gasto")
- Plano (before the household's first month with data: only "Sem dados neste mês", ADR-045): "Projeção do fim do mês" card first (see Início), then the household's budget groups (destinado · previsto · pago · sobra) and the economic balance (ADR-030):
  - Row title "<Grupo> · 32,0% (padrão 30,6%)": the month's share of the base with one decimal; the parentheses only when the household set a default (a non-zero one) and the month's amount differs from it (an R$ default shows "padrão R$ 6.000,00"). New households start with every group at 0% / R$ 0,00, so they show no "padrão" and no "Abaixo da meta". Dia a dia's amount is the month's envelope. Poupança below its default: "Abaixo da meta" in `brass` (with a dot, never color alone)
  - When the groups add up to less than the base: a "Sem destino: R$ X" line with a ghost "Mandar para a Poupança"; no permanent "Não destinado" row
  - "Ajustar este mês" opens the adjust sheet (below); "Usar o planejamento padrão" inside it when the month has its own values

### Ajustar este mês (sheet)
One block per group: name, two inputs side by side, % (one decimal) and R$; typing one updates the other. Under them, live: "Destinado R$ X · Previsto R$ Y · Sobra R$ Z", and "Previsto pede 32,0% · faltam 1,4 pontos" in `clay` (with ▲) when planned > allocated, or "· sobram 2,0 pontos" otherwise. A group typed in R$ shows its % with two decimals ("21,02"). At the bottom, live, in cents (ADR-043), only once the month has personal income (without it, only "Sem renda pessoal planejada neste mês: informe as receitas antes de ajustar."): "Total 100,0% · R$ 0,00 sem destino" when the groups add up to the personal income to the cent, else `clay` "▲ Sobram R$ X sem destino" or "▲ Faltam R$ X: o destinado passa da renda pessoal" + ghost "Completar com Poupança"; a ghost "Completar" beside Poupança sets it to income − the other groups; when any group is short: ghost "Cobrir faltas (sai da Poupança)", which raises each short group to exactly its planned amount and lowers Poupança by the same total; when Poupança is below a default the household set: `brass` warning "Poupança abaixo da meta (padrão 35,2%)". Primary "Salvar" disabled unless the allocations add up to the base to the cent.
Tapping an amount opens `EditAmountSheet` (percent items: "Pular este mês" and "Alterar % a partir deste mês" instead of an amount).

## 3. "+ Gasto" (bottom sheet from `FabGasto` or the top bar, any screen)
The single entry for debit/Pix and card purchases (ADR-044). It fits the screen from 375×667 up (`100dvh`, no page scroll) in three parts:
- **Top, fixed**: title "Novo gasto" + "Cancelar"; big amount (40px); context line: "hoje · débito ou Pix na conta corrente", or for a card "hoje · <Cartão> · fatura de jan/2027", a button that shows or hides the "Data da compra" field.
- **Middle, the only part that scrolls**: "Pago com" first: "À vista" (debit or Pix) | each card with its color swatch, one line scrolled sideways. With a card, inline: "Data da compra" (today by default, opened from the context line), Parcelas 1x 2x 3x 6x with the per-installment value, and the statement preview (ADR-042). Then category `Chip`s (most used first, one line scrolled sideways) and the optional description.
- **Bottom, fixed**: numeric keypad (1–9, 00, 0, ⌫; keys 44px), "Salvar e lançar outro" (secondary) · "Salvar e fechar" (primary).

From 1024px there is no keypad: the amount is a field, focused when the sheet opens. Continuing keeps "À vista" or the card, the date and the category, clears amount, description and installments, focuses the amount and shows a toast "Lançado: <descrição> R$ X". Opened by "+ Lançar compra" in a card's detail, that card is already chosen. Target: ≤ 3 taps.

**Statement preview** (ADR-042), `.t-caption` under the purchase date in every purchase form (here and the purchase edit sheet): "Entra na fatura de jan/2027 (vence 05/01)"; with installments a second line "3× de R$ 33,33 · última em mar/2027", plus "(1ª de R$ 33,34)" when the first carries the leftover cents. Live as date, amount and count change.

## 4. Contas (`/contas`)
`MonthPicker` (current month by default) chooses the month of every statement below; balances are always the current ones. Every account card has a 4px strip in its color, "Editar" (name, bank, color) and, collapsed by default, "Ver extrato (N)" with the month's transactions (a card: the purchases of the statement due in that month, without payments). Expanded cards stay expanded until the browser tab is closed.

In this order:
- Conta corrente: balance, "Conferir saldo" (enter real balance → adjustment "não identificado"), statement
- Cartões: card each (the statement due in the selected month: "Fatura do mês · vence dd/mm", total, closing date, badge "Sem registro" when nothing is recorded on it, ADR-045); detail: "+ Lançar compra" (opens "+ Gasto" with this card chosen; hidden on an archived card), upcoming statements timeline with committed installments, purchases (tap → edit or delete the whole purchase), "Informar fatura real", "Pagar fatura"; "Editar cartão" (name, bank, days, color; "Excluir" archives a card with history); "Faturas já existentes": one pre-loaded amount per month (month picker + amount), shown in the statement as "Parcelas anteriores" and summed into it
- Caixinhas: card each (name, bank, balance, goal `ProgressBar`, caption "Saldo conferido em dd/mm" once it has a balance update or yield; "Resgatar" in `clay`: amount up to the box balance + short reason → transfer to the conta corrente; "Registrar valor": the sheet below; movements are under "Ver extrato"). Under the section title, always visible (with or without boxes), a ghost "ⓘ Fundo de emergência" opens the sheet below; the marked box has the `Badge` "Reserva de emergência"
- Conta PJ (last card, ADR-031): balance, "Conferir saldo" (enter real balance → adjustment "não identificado"), month statement (receitas, custos, pró-labore and distribuições as "Transferência enviada"); without one: "Nenhuma Conta PJ ainda." + "Cadastrar Conta PJ", whose sheet asks for name, bank and "Saldo atual no banco"

### Registrar valor (sheet, ADR-056)
Title "Registrar valor em <caixinha>"; segmented "Depositar" (default) · "Atualizar saldo".
- **Depositar**: "Sai da conta corrente e entra na caixinha.", Valor, Data (today; no future date), primary "Depositar". Without a conta corrente: "Cadastre a conta corrente antes de movimentar a caixinha."
- **Atualizar saldo**: "Saldo atual (como aparece no banco ou na corretora)", Data (today; not in the future, not before the box was created). Live: "Saldo no app: R$ A" (on that date) + "· Rendimento: +R$ B" / "· Ajuste negativo: −R$ B" / "· Nada a registrar". "Salvar" is disabled until a balance is typed and while there is nothing to record. Lower than the app: `clay` "▲ O saldo informado é menor que o do app" + "A diferença será salva como ajuste negativo (perda ou taxa)."; "Salvar" turns into "Confirmar ajuste negativo" with a ghost "Voltar". In the statement the entry reads "Rendimento" or "Ajuste negativo (perda ou taxa)".

### Fundo de emergência (sheet, ADR-056)
From top to bottom:
- What it is: "É uma reserva para imprevistos: perda de renda, problemas de saúde ou consertos urgentes. O valor se baseia no que você gasta, não no que você ganha."
- "Seu custo mensal: R$ X (mediana de N meses)" or, with no closed month, "(baseado no plano deste mês)". Nothing to go by: "Ainda não dá para sugerir um valor. …" and no suggestion
- "Meses para cobrir": segmented 3 · 6 · 12 meses, saved on tap for the household; under it "Recomendado: 12 meses, porque sua renda vem do CNPJ." / "… 6 meses, porque você é CLT." / "… 12 meses, porque você ainda não informou como recebe."
- Trend, with closed months both now and 3 months ago: "há 3 meses: R$ A · agora: R$ B (+x%)" and "Seu custo mensal subiu x%." / "… caiu x%." / "… não mudou."
- With a following box: "✓ A meta da sua reserva acompanha a sugestão."
- "Sugestão: R$ Y" (`.t-title`) and, with a marked box, "Você tem R$ Z guardados (N% da sugestão)"
- Actions. No marked box: primary "Criar caixinha de reserva" → "Nova caixinha" prefilled (name "Reserva de emergência", goal = suggestion, checkbox "Esta caixinha é a minha reserva de emergência" on), all editable; when there are boxes, also secondary "Usar uma caixinha que já tenho" → select "Qual caixinha é a sua reserva?" + "Usar esta caixinha". Marked box: primary "Ajustar meta da reserva" → sheet with "Meta" prefilled with the suggestion (on a following box: "Ao salvar um valor diferente da sugestão, a meta deixa de acompanhá-la.")

The new box form created from here says "A meta acompanha a sugestão. Se você mudar o valor da meta, ela fica fixa.". "Editar caixinha" has the checkbox "Esta caixinha não rende" and, on the reserve, "Meta acompanha a sugestão"

Loading: "Carregando…"; failure: "Não foi possível calcular a sugestão." + "Tentar de novo". Amounts follow the eye toggle; the goal being edited stays visible.

## 5. Relatórios (`/relatorios`)
Tabs: Ano (below; until T19 and T22 land it is the whole screen, without the tab control) · Categorias (bars per category, top 5, vs previous month and average) · Onde economizar · Metas (evolution since the Jul–Dec/2026 baseline).
- Onde economizar: `StatCard` "Supérfluos no mês" with hint vs previous month and average ("▲ R$ X acima da média" in `clay` / "R$ X abaixo da média"); top superfluous categories (bars, amount right); per category a simulation line "Cortando 30% de <categoria>: R$ X/mês, R$ Y/ano" (from the category's monthly average). Empty: "Nenhum gasto supérfluo neste mês".

### Ano (ADR-058)
`YearPicker` "‹ 2026 ›" under the title (year in the address, `?ano=2026`, current year by default). The arrows stop at the household's first year with data and at next year (the plan and the committed installments reach it); a year typed in the address before that goes to the first one. The whole year is read at once: while it loads, three `Card`-shaped skeletons (`role="status"`, "Carregando o ano"); on failure "Não foi possível carregar o ano." + "Tentar de novo". Every amount follows the eye toggle. Blocks, in order, each a `Card` with an `InfoTip`:
1. **Resumo do ano**: six `StatCard`s: "Renda pessoal", "Gastos", "Guardado", "Gasto médio por mês", "Taxa de poupança" (guardado ÷ renda, one decimal; "—" and "Sem renda no ano" without income), "Rendimentos das caixinhas" (net of yields and negative adjustments, hint "À parte: não entram na renda nem no guardado"). When a counted month is after the current one: `.t-caption` "Os meses previstos entram na soma com os valores do plano."
2. **Mês a mês** (layout: Relatórios uses a column up to 1200px from 1024px; nothing may be wider than its card): `PairBars` "Renda e gastos por mês" (renda = solid `chart-1`, gastos = hatched `chart-4`; a forecast month is dashed, lighter and written "previsto"; a month before the household's first shows "—") and, below it, the table (scrolls inside its own box; the month column stays on the left with a thin edge shadow). Below 600px the table becomes one compact card per month (Renda pessoal, Gastos, Guardado, Sobra; "Ver por grupo" opens the groups) plus a "Total do ano" card; the chart shows a thin line for a month with no data. The summary cards fit as many 260px columns as the width allows (one on a phone). The table: Mês · Renda pessoal · one column per budget group except Poupança (Fixos, Cartões, Dia a dia, Outros by default) · Guardado · Sobra, then a "Total do ano" row. A month is a link (44px) to Mês → Plano of that month; months after the current one carry a `Badge` "previsto"; months before the first show "—". Negative "Sobra" is `clay` with its minus sign.
3. **Para onde foi o ano**: the same `Donut` and legend as Início (top 6 + "Demais categorias (N)", that row opens its categories, "Outros" never grouped) over the year's categorized spending: daily expenses by competence month and card purchases by statement month. Empty: "Nenhum gasto com categoria neste ano."
4. **Faturas dos cartões**: per card (archived ones with a statement in the year included) a color mark, its name and year total, and `MiniBars` of the 12 statements by due month in the card's color, all on one scale; below, a table Mês × cards with a total row (a month with no record shows "—"; each month links to Mês → Cartões). Empty: "Nenhuma fatura neste ano."
5. **Empresa**: only for the income profile CNPJ or Os dois. Table Mês · Receita · Custos · Lucro with a total row; each month links to Mês → Entradas.

What counts (ADR-058; no new rule, the month screens' own): renda = renda pessoal of the month's lines; gastos = the plan's groups except Poupança: items by their month amount, cards by the statements due in the month (what they charge, never the payments), Dia a dia by what was spent (its envelope in a month that has not started); guardado = deposits into savings boxes (the plan's Poupança in a month that has not started); sobra = renda − gastos − guardado. Statement payments, transfers, adjustments and yields are never spending; business costs never are personal spending. "Dia a dia" and "Cartões" never overlap. Months before the household's first month are left out of every sum and of the average.

## 6. Mais (`/mais`)
Dívidas (`/mais/dividas`, ADR-033; see below) · Admin (admins only, §6a) · Categorias (each row: name + switch "Essencial" / "Supérfluo", label always written, not color alone) · Planejamento padrão · Perfil de renda · Membros (§6c) · Ajuda (below 1024px only; from 1024px it is in the top bar) · Enviar sugestão (§9, every width) · Sair.
- Dívidas (`/mais/dividas`, ADR-033): title with `InfoTip` "Dívidas pagas fora do cartão. Atualize o saldo devedor todo mês pelo extrato do banco."; card "Em aberto": one row per debt (name, what is owed, `ProgressBar` "Pago", caption "Credor: X · 37,5% pago · Atualizado em mar/2026" or "Sem saldo informado") + "Nova dívida" (sheet: Nome, Credor, Valor original, Mês de início, Valor da parcela and Número de parcelas, both optional); card "Quitadas" for archived debts. Detail (`/mais/dividas/:id`): "Saldo devedor" card (amount, % paid, original amount, last update, "Atualizar saldo do mês", "Editar dívida", "Arquivar dívida quitada" only at zero / "Reativar dívida"); "Ritmo" card: "No ritmo atual, quitada em ~N meses (mmm/aaaa)" and the average monthly reduction of the last 6 balances; "Evolução do saldo" (inline SVG line, amounts in the text alternative); "Saldos informados" (one per month, tap to edit or delete); "Pagamentos" (paid Saídas items linked through "Dívida vinculada", with their total).
- Planejamento padrão (`/mais/planejamento`, ADR-030): `MonthPicker` for the month whose base is used for the conversion ("Base de dez/2026: R$ X"); one row per group: name, segmented "%" | "R$", the value input, and next to it the other unit computed with that base ("= R$ 8.511,11" / "= 21,6%"); "Total 99,9% de R$ X" (informative: an R$ default makes the total depend on the base); one primary "Salvar". Each row's "Editar" opens a sheet to rename and, for groups of items only, "Arquivar" (Cartões, Dia a dia and Poupança can't be archived); "+ Adicionar grupo" (name + default). The envelope lives here as Dia a dia's default; there is no Configurações do lar.

## 6b. Perfil de renda (`/mais/perfil`, ADR-051)
Three large radio options as in Boas-vindas step 2, the current one chosen; primary "Salvar", disabled until it changes. Choosing CNPJ or Os dois creates the Conta PJ at R$ 0,00 when missing ("✓ Perfil salvo. A Conta PJ foi criada…"). Going to Salário (CLT) opens the sheet "Esconder a parte da empresa?" (what disappears, nothing is deleted, months with Conta PJ movement keep it) with "Esconder e salvar". While the onboarding was skipped, a link "Montar meu plano".

With Salário (CLT), a month with no money moved through the Conta PJ shows no CNPJ block, Conta PJ balance, "Saldo final previsto" or "Já distribuído" in Entradas (whose caption names the conta corrente), no distribution box in Início, and does not count CNPJ items; Contas has no Conta PJ card.

## 6c. Membros (`/mais/membros`, ADR-057)
Title "Membros", "Quem está aqui vê e edita os mesmos dados que você.", then three `Card`s:
- **Pessoas** ("2 de 5" on the right), oldest first: name (`Badge` "Você" on the own row), "b***@example.com · desde dd/mm/aaaa" (only the own e-mail whole). Own row: ghost "Alterar meu nome" opens, in the row, "Seu nome" (60 characters max) with "Salvar" · "Voltar". Others: ghost "Remover" in `clay` → what happens ("<Nome> deixa de ver os dados desta casa. …") with "Confirmar remoção" · "Voltar".
- **Convites pendentes** (count on the right): e-mail, "Criado em dd/mm/aaaa", ghost "Ver convite" (the code box below, in the row) and "Cancelar convite" → "Confirmar cancelamento". Empty: "Nenhum convite pendente."
- **Convidar**: E-mail, primary "Gerar convite"; then the Admin's code box "Convite para <e-mail>": code, "Copiar código", "Mensagem para enviar" with the link https://pjepf.com.br/cadastro, the e-mail and the code, "Copiar mensagem". With 5 members: "A casa já tem 5 pessoas, o máximo." instead of the form. Errors: "E-mail inválido.", "Este e-mail já tem uma conta no app, …", "Já existe um convite pendente para este e-mail.", "A casa já tem 10 convites pendentes. …".

**"por <nome>"** in the caption of a row, only when the household has more than one member and who entered it is known and still a member: account and card statements, "Faturas já existentes", Mês → Entradas and Saídas (who created the item), Distribuições de lucro and a debt's Pagamentos.

## 6a. Admin (`/admin`)
Only for admins (ADR-049): the route sends anyone else to Início, and Mais shows "Admin" only to admins. Inside the `AppShell`. Title "Admin", then six `Card`s, each with an `InfoTip`:
- **Pedidos pendentes** (count on the right): one row per pending request: name (a renewal adds the `Badge` "Renovação" and the caption "Casa: <nome> · acesso até dd/mm/aaaa"), "e-mail · dd/mm/aaaa hh:mm", the message in `ink-muted`; a "Prazo de acesso" select (30 dias · 60 dias (default) · 90 dias · 1 ano · Até uma data, which shows a date field "Até o dia" · Sem prazo; a missing or past date: "Escolha uma data a partir de hoje."); secondary "Aprovar" and ghost "Recusar" in `clay` (a second tap, "Confirmar recusa", decides). Approving a renewal shows "✓ Renovação aprovada para <casa>." and no code. Approving shows a box (`pine-soft`, `pine` border) "Convite para <e-mail>": the code large, "Copiar código", a read-only "Mensagem para enviar" with the link https://pjepf.com.br/cadastro, the e-mail and the code, and "Copiar mensagem"; a copied button reads "Copiado ✓". Empty: "Nenhum pedido pendente."
- **Gerar convite**: E-mail; "Casa" segmented "Casa nova" · "Entrar numa casa existente" with a help line ("A conta é criada com uma casa nova, vazia." / "A conta é criada sem casa. Depois do cadastro, ligue a pessoa à casa dela."); for "Casa nova" the same "Prazo de acesso" select; primary "Gerar convite" (the screen's one `pine` button); the same code box below.
- **Casas** (count on the right, ADR-054): every household, newest first: name, the members' e-mails (or "Sem membros"), "Criada em dd/mm/aaaa", a status `Badge`: "Sem prazo" (neutral), "Até dd/mm/aaaa" (ok), "Termina em N dias · dd/mm/aaaa" (estimated), "Expirou em dd/mm/aaaa" (alert); ghost "Alterar prazo" opens, in the row, the "Prazo de acesso" select, the help "Dias contam a partir do fim do prazo atual, ou de hoje se ele já passou.", a live "Novo prazo: dd/mm/aaaa" (or "Sem prazo"), secondary "Salvar prazo" and ghost "Voltar".
- **Códigos**: every code, newest first: e-mail (or "Qualquer e-mail"), caption "CODE · casa nova|casa existente · date", `Badge` "Sem uso" (estimated) / "Usado" (ok) / "Revogado" (neutral) and, for unused ones, ghost "Revogar" → "Confirmar revogação".
- **Código geral**: "✓ Pedidos abertos" or "— Pedidos fechados"; caption "Código geral definido · alterado em …" or `brass` "▲ Nenhum código geral definido. …"; secondary "Fechar pedidos" / "Abrir pedidos"; field "Novo código geral" (at least 8 characters) + secondary "Salvar código geral" → "✓ Código geral salvo.". The current code is never shown.
- **Mensagens** (`/admin#mensagens`, "N novas" on the right, ADR-055): what came through "Enviar sugestão", newest first. Two selects side by side, "Tipo" (Todos · Sugestão · Problema) and "Situação" (Todas · Nova · Em análise · Resolvida). Each row: `Badge`s for type (Problema `alert`) and status (Nova `estimated`, Em análise neutral, Resolvida `ok`), the message, captions "a***@example.com · Casa: <nome>|Sem casa · date" and "Tela: <rota> · Versão: <7 characters> · Janela: <size>", the browser, and "Nota: …" when there is one; ghost "Alterar situação" opens, in the row, "Situação", "Nota" (only admins see it), secondary "Salvar" and ghost "Voltar". Empty: "Nenhuma mensagem ainda." / "Nenhuma mensagem com esses filtros."

A user without a household (e.g. an admin): Início shows only "Sua conta ainda não faz parte de um domicílio." and, for an admin, the link "Abrir o Admin".

## 7. Fechamento do mês (sheet)
"Fechar mês" next to the month picker (ADR-032, ADR-040). Sheet: Falta pagar (count + total, "Ver os itens" → Saídas), Poupança destinado · já transferido · falta transferir, Sobra além do plano (economic balance when positive); "Valor a mover para a caixinha" prefilled with falta transferir + sobra, editable; "Caixinha" select (first below its goal, else "Excedente", else the first); `brass` "▲ Mais do que a conta corrente tem agora" when the amount is above checking. "Transferir e fechar" (primary) · "Fechar sem transferir". A closed month is read-only until reopened (see §2); reopening changes no data and keeps any transfer made.

## 8. Ajuda (`/ajuda`)
Public (no login, ADR-046), without the `AppShell`. Renders `docs/GUIDE.md` itself, so the text lives in one place. One column, max-width 720px, `ink` text, line height 1.65, light and dark from the tokens. Top: "Voltar ao app" link; the guide's title; a "Sumário" card with a link per section and subsection. Every heading has an id from its title without the number and accents (`/ajuda#cartoes`). Wide tables scroll inside their own box.

## 9. Enviar sugestão (sheet, ADR-055)
From Mais, the top bar and the expired screen. Segmented "Sugestão" (default) · "Problema"; `Field` "Mensagem" (textarea, 2000 characters max, help "N de 2000 caracteres."); `.t-caption` "Vamos enviar junto: tela atual, versão do app e navegador"; primary "Enviar". Success replaces the form: "✓ Obrigado! Recebemos sua mensagem." and "Fechar". Errors keep what was typed: "Escreva sua mensagem.", "Você já enviou 10 mensagens hoje. Amanhã você pode enviar mais.", "Não foi possível enviar. Tente novamente.".

## States
Empty ("Nenhuma caixinha ainda" + create button), loading (skeleton rows), alerts (overspend, high unidentified, withdrawal), paid vs pending never by color alone.
