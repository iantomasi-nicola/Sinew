-- The pulling session, running while the pushers write. It only follows the
-- cursor (no overlap window, ADR 0002 [R1]) and applies rows by LWW, like a
-- client. When the pushers are done it drains and must hold exactly the
-- server state (P1): a row skipped by the cursor would be missing for good.

set role authenticated;
select test_support.act_as('11111111-1111-4111-8111-111111111111');

create temp table local_copy (id uuid primary key, hlc text collate "C" not null, data jsonb);

do $$
declare
  pos         bigint := 0;
  page        jsonb;
  was_done    boolean;
  pulls       int := 0;
  rows_pulled int := 0;
  missing     bigint;
begin
  loop
    -- Read the flag before pulling: a pull that starts after the pushers
    -- finished sees all their commits.
    was_done := (select done from test_support.ctl);
    page := public.pull_records(pos, 7);
    pulls := pulls + 1;
    rows_pulled := rows_pulled + jsonb_array_length(page -> 'rows');
    insert into local_copy (id, hlc, data)
    select (r ->> 'id')::uuid, r ->> 'hlc', r -> 'data' from jsonb_array_elements(page -> 'rows') r
    on conflict (id) do update set hlc = excluded.hlc, data = excluded.data
      where excluded.hlc > local_copy.hlc;
    pos := (page ->> 'nextCursor')::bigint;
    exit when was_done and not (page ->> 'hasMore')::boolean;
    if not (page ->> 'hasMore')::boolean then
      perform pg_sleep(0.001);
    end if;
  end loop;

  select count(*) into missing from (
    (select id, hlc::text, data from public.records except select id, hlc::text, data from local_copy)
    union all
    (select id, hlc::text, data from local_copy except select id, hlc::text, data from public.records)) d;
  perform test_support.check_eq(missing, 0::bigint, 'cursor-only puller converges on the server state (P1)');
  raise notice 'concurrency: % pulls, % rows pulled, % keys converged', pulls, rows_pulled, (select count(*) from local_copy);
end $$;
