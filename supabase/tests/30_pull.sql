-- pull_records: pages in server_seq order, cursor arithmetic, replaced rows move.

set role authenticated;
select test_support.act_as('11111111-1111-4111-8111-111111111111');

select public.push_records(
  (select jsonb_agg(test_support.row('logs', ('90000000-0000-4000-8000-00000000000' || i)::uuid,
                                     test_support.hlc(1000 + i, 0, 'pc'), i) order by i)
     from generate_series(1, 5) i));

do $$
declare
  page   jsonb;
  pos    bigint := 0;
  seen   int[] := '{}';
  pages  int := 0;
begin
  loop
    page := public.pull_records(pos, 2);
    pages := pages + 1;
    seen := seen || array(select (r -> 'data' ->> 'v')::int from jsonb_array_elements(page -> 'rows') r);
    perform test_support.check(
      (select bool_and((r ->> 'serverSeq')::bigint > pos) from jsonb_array_elements(page -> 'rows') r) is not false,
      'every row is after the cursor');
    pos := (page ->> 'nextCursor')::bigint;
    exit when not (page ->> 'hasMore')::boolean;
  end loop;
  perform test_support.check_eq(seen, array[1, 2, 3, 4, 5], 'pages return every row once, in push order');
  perform test_support.check_eq(pages, 3, 'five rows in pages of two take three pulls');

  page := public.pull_records(pos, 2);
  perform test_support.check_eq(page -> 'rows', '[]'::jsonb, 'nothing after the last cursor');
  perform test_support.check_eq((page ->> 'nextCursor')::bigint, pos, 'empty page keeps the cursor');
  perform test_support.check_eq((page ->> 'hasMore')::boolean, false, 'empty page has no more');

  -- Replacing row 2 gives it a new server_seq: it is the only row after the cursor.
  perform public.push_records(jsonb_build_array(
    test_support.row('logs', '90000000-0000-4000-8000-000000000002', test_support.hlc(2000, 0, 'pc'), 20)));
  page := public.pull_records(pos, 10);
  perform test_support.check_eq(jsonb_array_length(page -> 'rows'), 1, 'only the replaced row is new');
  perform test_support.check_eq(page -> 'rows' -> 0 -> 'data', '{"v": 20}'::jsonb, 'the new version is pulled');
  perform test_support.check_eq(
    (select string_agg(k, ',' order by k) from jsonb_object_keys(page -> 'rows' -> 0) k),
    'collection,data,deleted,hlc,id,serverSeq', 'row shape');
end $$;
