# Design — PJ&PF

Source of truth: the "PJ&PF" design system (tokens in `design/tokens.json`). Screens: `design/SCREENS.md`.
Look: a calm ledger. Warm paper, dark ink, one brand green; color only when something needs attention.

## Principles
1. Numbers first: amounts are the largest, darkest text on a card; labels small above them in `ink-muted`.
2. Lines, not shadows: cards are `surface-raised` + 1px `line` border. No shadows, no gradients.
3. Color means something: `pine` = brand/primary action; `brass` = look soon (estimated, pending, envelope > 80%); `clay` = problem (overspend, savings withdrawal, high unidentified).
4. Never color alone: status always pairs with an icon or sign (✓, ▲, dot, −).
5. Positive balances are `ink`, not green. Only negatives/overspend turn `clay`.
6. One `pine` primary button per screen. Touch targets ≥ 44px.

## Tokens → CSS
`src/ui/tokens.css` is generated from `design/tokens.json` by `scripts/build-tokens.mjs`:
- colors → `--<name>` on `:root` (light) and inside `@media (prefers-color-scheme: dark)` (dark)
- type styles → `--font-sans` plus utility classes `.t-amount-xl`, `.t-title`, `.t-heading`, `.t-body`, `.t-label`, `.t-caption`
- spacing → `--space-1..8`; radius → `--radius-sm|md|lg`
Never hardcode a hex or px value that a token covers. Amounts use `font-variant-numeric: tabular-nums` (`.num`).
Font: Manrope (Google Fonts link in `index.html`, weights 400/500/600/700).

## Chart palette
`chart-1` blue, `chart-2` pine, `chart-3` plum, `chart-4` amber, `chart-5` rose, `chart-6` gray, plus `chart-rest` taupe (only the donut's "Demais categorias" bucket); each ≥ 3:1 against `surface-raised` in both themes. **Only in charts** (donut slices and their legend marks, bars, a card's color mark): never for text, buttons, borders or status. Status stays `brass` / `clay`, and a chart color never carries meaning alone: every slice and bar has its name and value written (ADR-037).

Charts are inline SVG, no chart library. Amounts in them (labels, center totals, text alternatives) go through `Money` / `useMoneyText`.

## Account colors
Each account (conta corrente, Conta PJ, caixinha, card) has one of 10 colors (ADR-041): `account-red`, `-orange`, `-yellow`, `-green`, `-teal`, `-blue`, `-indigo`, `-purple`, `-pink`, `-gray`, each with a strong value (≥ 3:1 on `surface` and `surface-raised`, both themes) and a `-soft` tint (`ink` ≥ 4.5:1 on it). Defaults: Conta PJ yellow, conta corrente red, caixinhas teal, cards blue, pink, purple, orange, green, gray in turn.
Use: borders, 4px strips, swatches, the selected tab's tint, a card's color mark and its bars. **Never text**: text stays `ink` / `ink-muted`. **Never the only cue**: the account is always named. Set `data-accent="<color|pine|neutral>"` and style with `--accent` / `--accent-soft`.

## Type
| Class | Size/line/weight | Use |
|---|---|---|
| `.t-amount-xl` | 32/36 700 | headline number of a card |
| `.t-title` | 20/26 700 | screen and sheet titles |
| `.t-heading` | 16/22 600 | card titles, row amounts |
| `.t-body` | 15/22 400 | row names, text |
| `.t-label` | 13/18 600 | labels, chips, buttons |
| `.t-caption` | 12/16 500 | badges, dates, helper text |

## UI kit (`src/ui/`) — every screen builds from these
| Component | Props (summary) | Notes |
|---|---|---|
| `AppShell` | `children`, `expenseSheet`, `notifications?`, `feedback?` | header (bell, hide-values eye toggle) + scroll area + `BottomNav` + `FabGasto`; side margin `space-4` |
| `NotificationBell` | `count`, `open`, `onOpenChange`, `children` | 44px bell with a `brass` count badge (none at 0); panel "Pendências": popover from 1024px, `BottomSheet` below |
| `DashCard` | `title`, `aside?`, `help?`, `tone: default|dark`, `children` | a block of Início; `dark` = `ink` background with `surface` text |
| `Donut` | `slices: {key, cents, color}[]`, `label` | SVG ring in chart colors, `label` + total (`Money`) in the center; the legend is the screen's |
| `Sparkline` | `values` | SVG line with a soft area, no axes; decorative (the balance is written beside it) |
| `MiniBars` | `bars: {label, cents}[]`, `max`, `color`, `label` | small SVG columns with month labels; amounts in the text alternative |
| `PairBars` | `bars: {label, first, second, forecast?, empty?}[]`, `firstName`, `secondName`, `firstColor`, `secondColor`, `label`, `forecastLabel` | two bars per month on one scale; the first series solid, the second hatched with an outline, so color is never the only cue; a forecast month is dashed and lighter and labeled; an empty month shows "—"; legend inside; amounts in the text alternative |
| `SplitBar` | `parts: {key, name, cents, color, hatched?}[]`, `label` | one SVG bar split in parts of one whole (chart colors); a part may be hatched so color is never the only cue; the legend with names and values is the screen's; amounts in the text alternative |
| `YearPicker` | `year`, `first`, `last`, `onChange` | ‹ 2026 › with 44px arrows; the arrow at `first` / `last` is disabled, not hidden |
| `PlanBar` | `paid`, `planned`, `allocated`, `color`, `label` | SVG bar: fill = paid, tick = planned, end = allocated; fill `brass` when planned > allocated, `clay` when paid > allocated |
| `DueDate` | `date` ('YYYY-MM-DD' or null), `late?` | 44px chip with day and month ("05 DEZ"); "—" without a date; `clay-soft` when late |
| `TopNav` | `active` | desktop (≥ 1024px) nav links of the top bar |
| `AccentCaption` | `accent`, `caption`, `sticky?` | 4px strip in the accent over a `.t-label` caption saying where money moves; sticky at the top of a Mês tab |
| `ColorPicker` | `value`, `onChange` | the 10 account colors as 36px circles filled with the strong value, in 44px targets, one wrapping row, gap `space-3`; chosen = 2px `ink` ring with 2px offset + white check, `aria-pressed`; its name written below |
| `Money` | `cents`, `tone?` (`default|muted|alert`) | the only way to render an amount: `.num`, `R$ 1.234,56` / `−R$ 85,00`; shows "R$ •••••" when hide-values is on (per device); never used inside inputs |
| `BottomNav` | `active` | 5 items: Início, Mês, Contas, Relatórios, Mais; active `pine`, others `ink-muted`; 72px tall |
| `FabGasto` | `onClick` | floating "+ Gasto", `pine`, `radius-lg`, above nav, bottom-right |
| `MonthPicker` | `month`, `onChange` | ‹ label ▾ ›; arrows ±1 month across years; label opens a sheet with year ‹ › and a 4×3 month grid + "Ir para o mês atual" |
| `Card` | `title?`, `aside?`, `accent?`, `children` | `surface-raised`, `line`, `radius-md`, padding `space-4`; `accent` = 4px top strip in an account color |
| `StatCard` | `label`, `amount`, `hint?`, `hintTone?` | label above `.t-amount-xl` |
| `ItemRow` | `name`, `amount`, `badge?`, `status`, `onToggle`, `onEditAmount` | min 56px; paid = ✓ + amount `ink-muted`; pending = `brass` dot |
| `Badge` | `tone: neutral|estimated|alert|ok` | `.t-caption`, `radius-sm`, soft bg + strong text |
| `ProgressBar` | `value`, `max`, `label?` | 8px; track `pine-soft`; fill `pine`, `brass` > 80%, `clay` > 100%; % also written |
| `Button` | `variant: primary|secondary|ghost` | primary `pine`/`on-pine`, `radius-md`, height 48 |
| `ButtonGroup` | `fill?`, `children` | the only way to put action buttons side by side: flex row, gap `space-3` (also between wrapped lines), equal height (≥ 48px); `fill` shares the row width. No per-screen gap or margins between buttons |
| `Chip` | `selected`, `onClick` | selected `pine-soft` + `pine` border/text |
| `BottomSheet` | `open`, `title`, `onClose`, `children` | below 600px: from the bottom, top radius `radius-lg`, grab handle; from 600px: centered dialog, max-width 480px, max-height 90vh with internal scroll, `radius-lg` on all corners, no handle. Both: `surface-raised`, dim backdrop, focus trapped, Esc and backdrop close. `className="sheet--fit"` = full `100dvh` that never scrolls itself: its content has one scrolling area ("+ Gasto") |
| `AmountInput` | `value` (cents), `onChange` | BRL mask from digits; numeric keypad on mobile |
| `InfoTip` | `text` | small ⓘ icon button (44px hit area) that opens a short popover/sheet with the help text; `aria-label="Ajuda: <title>"` |
| `ItemFormSheet` | `kind`, `onSave`, `groups?`, `debts?`, `context?` | BottomSheet form: Nome, "Tipo de valor" segmented Fixo / % de… (only for a recurring item whose kind allows a base, ADR-026), Valor (AmountInput) or Percentual + base select ("Sobre": Receita do CNPJ for business costs; Lucro do CNPJ / Renda pessoal for outflows), Frequência (Todo mês / Só uma vez as a segmented control), Mês inicial (month select in pt-BR, never the browser's English date picker), "Sem data de fim" checkbox (default on) revealing Mês final, "É o pró-labore" only for business costs; "É salário" (with help) only for recurring personal income (ADR-050); "Grupo do plano" select of the household's item groups for fixed and other outflows (ADR-030); "Dívida vinculada" select (Nenhuma + the open debts, ADR-033) for the same outflows when `debts` is given; one primary "Salvar" |
| `Breadcrumb` | `crumbs`, `origin?`, `sheet?`, `onFollow?` | "Início › Mês › Plano", `.t-label` `ink-muted` links (current in `ink`), 44px; "← Voltar para X" in `pine`. Rendered by `AppShell` and `BottomSheet` (its `crumb` prop shortens the sheet's name); a detail screen names itself with `useCrumbName` |
| `Hint` | `text`, `action`, `to`, `state?`, `onDismiss` | dashed `pine` border on `surface-raised`, text, secondary link-button, × (44px). Never blocks |
| `Field` | `label`, `help?`, `error?`, `children` | label `.t-label` above input; inputs 48px, `radius-sm`, 1px `ink-muted` border, focus ring `pine`; help/error `.t-caption` below |
| `Toast` | `message` (null = hidden), `onDone` | `role="status"` line with ✓, `pine-soft` + `pine` border, `ink` text; calls `onDone` after 4 s; amounts in it go through `useMoneyText` |
| `EditAmountSheet` | `item`, `onSave(scope)`, `context?` | value + "Só este mês" / "A partir deste mês" + "Encerrar a partir deste mês"; a percent item shows its computed value and caption, "Alterar % a partir deste mês" (percent field) + "Pular este mês" (or "Voltar a calcular este mês" when skipped) instead of an amount |

## Voice (UI copy pt-BR)
Short and plain: "Falta pagar", "Conferir saldo", "Mover para caixinha". Verb-first buttons, sentence case. No exclamation marks, no emoji. Money `R$ 1.234,56`, negative `−R$ 85,00`, months `dez/2026`.
Accounts are named "Conta corrente", "Conta PJ" (the business account, ADR-031) and "caixinha"; money leaving the Conta PJ for the owner is a "distribuição de lucro".

## Icons
One outline set, 24px, 1.75 stroke (Lucide-style), inline SVG. `ink-muted` by default, status color when carrying status. `aria-hidden` on decorative icons; `aria-label` on icon-only buttons.
