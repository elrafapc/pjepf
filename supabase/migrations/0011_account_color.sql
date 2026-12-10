-- P-1 — Account colors (ADR-041). Every account has a color from the palette in
-- design/tokens.json; the app falls back to the type's default when it is null. No new table:
-- accounts keeps its RLS policies (0002).

alter table public.accounts
  add column color text check (
    color is null
    or color in ('red', 'orange', 'yellow', 'green', 'teal', 'blue', 'indigo', 'purple', 'pink', 'gray')
  );

update public.accounts
   set color = case type when 'business' then 'yellow' when 'checking' then 'red' else 'teal' end
 where type <> 'card';

-- Cards keep the chart colors Início gave them: by age among the household's active cards.
with ordered as (
  select id, row_number() over (partition by household_id order by archived, created_at) - 1 as position
    from public.accounts
   where type = 'card'
)
update public.accounts a
   set color = (array['blue', 'pink', 'purple', 'orange', 'green', 'gray'])[(o.position % 6)::int + 1]
  from ordered o
 where a.id = o.id;
