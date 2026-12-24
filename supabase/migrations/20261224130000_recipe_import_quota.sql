-- Rate limit of the `recipe-import` Edge Function (SNW-169): at most 20 pages per user per hour.
--
-- The function calls consume_recipe_import_quota() with the caller's own JWT, before it downloads anything.
-- The limit is a constant of the function, not a parameter: a client that calls the RPC directly can only
-- spend its own quota, never raise it. The table has no policy and no grant: nobody reads or writes it directly.

create table public.recipe_import_hits (
  user_id uuid        not null,
  at      timestamptz not null default now()
);

create index recipe_import_hits_user_at_idx on public.recipe_import_hits (user_id, at);

alter table public.recipe_import_hits enable row level security;
revoke all on table public.recipe_import_hits from public, anon, authenticated, service_role;

-- true: the page may be read and the hit is recorded. false: the limit is reached, nothing is recorded.
-- A per-user advisory lock makes count-then-insert atomic when two requests arrive together.
create function public.consume_recipe_import_quota()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  max_hits constant int      := 20;
  win      constant interval := interval '1 hour';
  uid      uuid := auth.uid();
  used     int;
begin
  if uid is null then
    raise exception 'consume_recipe_import_quota: not authenticated' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('recipe-import:' || uid::text, 0));
  delete from public.recipe_import_hits where user_id = uid and at < now() - win;
  select count(*) into used from public.recipe_import_hits where user_id = uid;
  if used >= max_hits then
    return false;
  end if;
  insert into public.recipe_import_hits (user_id) values (uid);
  return true;
end;
$$;

revoke all on function public.consume_recipe_import_quota() from public, anon, authenticated, service_role;
grant execute on function public.consume_recipe_import_quota() to authenticated;
