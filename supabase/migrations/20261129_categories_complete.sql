-- Category picker fix (ships with web + app 1.3).
--
-- App 1.2's recipe form had three category bugs:
--   1. Its picker listed only the 12 built-in categories, never the user's own.
--   2. Every save wrote the picker's list, so saving ANY edit dropped the
--      recipe out of every custom category it had matched by keyword.
--   3. New recipes (Add screen, written by hand) were saved with an empty
--      list - which reads as "in no category, and I meant it" - so they
--      appeared in no category at all.
--
-- Fix, client side: the picker shows the user's real categories and a save
-- writes `categories` only when the user actually changed them. The list it
-- writes covers every category the user has, so it is marked complete.
--
-- How the app reads a recipe now (src/lib/categories.ts, recipeInCategory):
--   categories NULL                -> automatic: keyword matching decides
--   categories_complete = true     -> the list is the whole truth
--   a list with complete = false   -> written by 1.2: the truth for built-in
--                                     categories only; custom ones keep
--                                     following their keywords
--
-- MUST be applied BEFORE deploying the web build that writes
-- categories_complete; otherwise every category change fails on an unknown
-- column.

begin;

alter table public.recipe_recipes
  add column if not exists categories_complete boolean not null default false;

comment on column public.recipe_recipes.categories is
  'User-chosen category slugs (see src/lib/categories.ts). NULL = automatic (keyword matching). Read together with categories_complete.';
comment on column public.recipe_recipes.categories_complete is
  'True when categories was saved from a picker listing all of the user''s categories, custom ones included. False = legacy 1.2 list, which only speaks for the built-in categories.';

-- Bug 3's victims: an empty list from 1.2 was almost never a deliberate
-- "no categories" - it is what an untouched new recipe got. Back to automatic.
update public.recipe_recipes
   set categories = null
 where cardinality(categories) = 0
   and not categories_complete;

-- 1.2 builds stay installed until people update, and they keep writing empty
-- lists for new recipes. Turn those into "automatic" as they arrive. A 1.3
-- picker that deliberately clears everything sends categories_complete = true
-- and is left alone. Safe to drop once 1.2 is no longer in use.
create or replace function public.recipe_categories_empty_to_null()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if cardinality(new.categories) = 0 and not new.categories_complete then
    new.categories := null;
  end if;
  return new;
end;
$$;

drop trigger if exists recipe_categories_empty_to_null on public.recipe_recipes;
create trigger recipe_categories_empty_to_null
  before insert or update of categories, categories_complete on public.recipe_recipes
  for each row execute function public.recipe_categories_empty_to_null();

commit;

notify pgrst, 'reload schema';

-- Verify (expect empty_lists = 0 and complete_lists = 0 right after running):
select
  count(*) filter (where categories is null)                             as automatic,
  count(*) filter (where categories is not null and not categories_complete) as legacy_lists,
  count(*) filter (where categories_complete)                            as complete_lists,
  count(*) filter (where cardinality(categories) = 0)                    as empty_lists
from public.recipe_recipes;

-- Rollback (only together with rolling the web build back to 1.2 code):
--   drop trigger if exists recipe_categories_empty_to_null on public.recipe_recipes;
--   drop function if exists public.recipe_categories_empty_to_null();
--   alter table public.recipe_recipes drop column if exists categories_complete;
-- The empty lists turned into NULL are not restored; NULL is what they should
-- have been.
