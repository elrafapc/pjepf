# History import (T20, dry run)

Reads the household's old spreadsheet and shows what the app would get for jan/2024–nov/2026
(Dec/2026 on lives in the app, ADR-023), limited to the months before the household's first
month with data (ADR-060). **Nothing is written**: no database, no file, no environment
variable. Writing is T21.

```sh
npm run import:parse -- "data/<spreadsheet>.xlsx" [--map data/import-map.json] \
  [--backup backups/<file>.json | --app-start YYYY-MM] [--redact] [--names] [--verbose]
```

- The spreadsheet stays under `data/` (gitignored; `check-private` fails if one is tracked).
- Output goes to your terminal only. `--redact` hides amounts, so the output can be shared;
  item and card names show only with `--names` (cards are `#1`, `#2`… otherwise).
- `--map` (default `data/import-map.json`) holds every personal label, so it lives under
  `data/` too:
  - `income`: income label → `business_revenue` | `personal_income` (`""` = a row with no label)
  - `cards`: "variáveis" label → card name in the app, or a list of
    `{ "card", "from"?, "until"?, "withLabel"? }` (months `YYYY-MM-01`; `withLabel`: the rule applies
    only when the same month also has one of those labels), tried in order, when a label changed hands
  - `variableOther`: "variáveis" label → `other_outflow` (a row that is not a card)
  Labels are compared without accents and case. A row the map does not cover is **pending**,
  with its reason (`income-label`, `card-label`, `income-outside-formula`); T21 refuses to
  write while any is left.
- The cutoff (the household's first month with data) comes from a backup file
  (`npm run backup`, ADR-034) with `--backup`, which also lists the cards, conta corrente and
  emergency-fund box the household lacks, or from `--app-start`. Without either, the report says
  the cutoff is unknown. The dry run never connects to the database.
- `--write` and `--create-accounts` are refused until T21.

## What it does

1. `xlsx.ts` unzips the file and reads cells, cached formula values and formulas (no dependency).
2. `layout.ts` finds each month (`JANEIRO`…) and block (`ENTRADAS`, `FIXAS`, `VARIÁVEIS`,
   `OUTRAS`, `RETIRADA`, `RIPC BILLS`, `POUPANÇA`) by label, in both the 2024 and the
   2025/2026 column layouts.
3. `mapping.ts` turns rows into records shaped like the app's model (ADR-060): income rows split
   by the signs in the `SALDO FINAL` / `Total` formula, the pró-labore as the owner's salary,
   statements by due month (one per card and month), `OUTRAS` as other outflows, `RETIRADA` rows
   as à vista spending, fixed rows that repeat the business-bills total skipped; the emergency
   fund's month-end balance of M from the "Mês Anterior" of M+1 (dec/2023–nov/2026). The other
   savings rows (its "Retirada" sums the `RETIRADA` block) are skipped with a reason.
4. `reconcile.ts` compares each block with the sheet's own totals and explains the known gaps.
5. `appState.ts` reads the cutoff and accounts from a backup file.

Tests (`importHistory.test.ts`) build a made-up workbook in memory with `fakeXlsx.ts`; no real
file or value is used.
