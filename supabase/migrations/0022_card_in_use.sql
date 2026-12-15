-- "Cartão fora de uso" (T20b, ADR-061). A card that is no longer used stays with its history but
-- is shown only in months where it has something. Meaningful for cards only; ignored for the other
-- account types. No policy change: the existing accounts policies cover the column.

alter table public.accounts
  add column in_use boolean not null default true;
