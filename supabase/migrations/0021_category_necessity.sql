-- Categories get a necessity (T19, ADR-059): essential, superfluous or not yet classified.
-- Every existing and new category starts unclassified; the household decides. No default per
-- category name, and no policy change: the existing categories policies already cover the column.

alter table public.categories
  add column necessity text not null default 'unclassified'
  check (necessity in ('essential', 'superfluous', 'unclassified'));
