# History import (T20 dry run, T21 write mode)

Reads the household's old spreadsheet and loads jan/2024–nov/2026 into the app (Dec/2026 on lives
in the app, ADR-023), only the months before the household's first month with data (ADR-060).
The default is a **dry run**: nothing is written.

```sh
# Dry run against a backup (no database, no secret key)
npm run import:parse -- "data/<spreadsheet>.xlsx" --backup backups/<file>.json --household <uuid> \
  [--map data/import-map.json] [--redact] [--names] [--verbose]

# Write (reads the household live, then asks you to type IMPORTAR <N> MESES)
npm run import:parse -- "data/<spreadsheet>.xlsx" --write --household <uuid> [--create-accounts]

# Undo a batch whole (asks you to type DESFAZER <batch>)
npm run import:parse -- --undo history-<12 hex> --household <uuid>
```

- The spreadsheet, the map and backups stay out of Git (`check-private` fails if one is tracked).
- Output goes to your terminal only. `--redact` hides amounts; item and card names show only
  with `--names` (cards are `#1`, `#2`… otherwise, the same number in the report and the plan).
- `--map` (default `data/import-map.json`) holds every personal label:
  - `income`: income label → `business_revenue` | `personal_income` (`""` = a row with no label)
  - `cards`: "variáveis" label → card name in the app, or a list of
    `{ "card", "from"?, "until"?, "withLabel"? }` tried in order, when a label changed hands
  - `variableOther`: "variáveis" label → `other_outflow` (a row that is not a card)
  - `cardDays`: card name → `{ "closingDay", "dueDay" }` for the cards `--create-accounts` creates
  Labels are compared without accents and case. A row the map does not cover is **pending**;
  the write refuses to run while any is left.
- A backup made with `npm run backup` holds every household: `--household` picks one.

## What --write does

1. Reads the household live with `SUPABASE_SECRET_KEY`, taken from `.env.local` only (never from
   the shell): accounts, balances, the first month with data (the cutoff) and any earlier batch.
2. Refuses unless: the household exists; its first month with data is dez/2026 (the history ends
   right before it); no row is pending; validation passes; no earlier `history-` batch is there;
   every account it needs exists (or `--create-accounts`).
3. Builds one payload (`write.ts`) and runs the checks in memory (`simulate`): every account's
   balance identical, every imported statement paid, nothing in or after the cutoff, the pró-labore
   item ended before it, no month closed. It prints the plan and the checks.
4. Asks you to type `IMPORTAR <N> MESES` (no terminal → refused).
5. Calls `import_history_batch` (migration 0023): everything in **one transaction**, which runs the
   same checks again, plus a fingerprint of every row the cutoff month on is computed from, and
   rolls everything back if any fails.
6. Reads every balance again and prints before → after.

What is written (ADR-060): plan lines as one-off `month_entries`, done, with no transaction
("retirada" rows as other outflows); the pró-labore as one recurring item ended before the cutoff
with a done entry per month; each statement as a `preloaded_statement` on its card (closing day)
plus a payment transfer from the conta corrente (due date; one that closed
before jan/2024 is dated 01/01/2024), with the conta corrente's opening
balance raised by what they paid; the emergency fund's month-end balances (zeros included) in
`account_balance_history`. Cards created by `--create-accounts` start out of use (ADR-061).
Every row carries the batch id `history-<first 12 hex of sha256(spreadsheet + map)>`;
`import_batches` records the opening changes, so `--undo` removes it whole.

## Files

1. `xlsx.ts` unzips the file and reads cells, cached formula values and formulas (no dependency).
2. `layout.ts` finds each month and block by label, in both column layouts.
3. `mapping.ts` turns rows into records shaped like the app's model (ADR-060).
4. `reconcile.ts` compares each block with the sheet's own totals and explains the known gaps.
5. `appState.ts` reads the household's state from a backup file; `db.ts` reads it live and calls
   the two database functions.
6. `write.ts` builds the payload, simulates the checks, prints the plan and runs write and undo.

Tests (`importHistory.test.ts`, `write.test.ts`) use made-up workbooks and records and a fake
database; `npm run rls-check` runs the real functions on a temporary household with made-up values,
including a batch that must roll back.
