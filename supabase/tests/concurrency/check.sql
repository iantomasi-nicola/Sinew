-- After the parallel sessions (superuser): the server holds the LWW winner of
-- every key (P2) and every other version is in history (P3).
select set_config('sinew.test_n', :'n', false);
do $$
declare
  n constant int := (select current_setting('sinew.test_n')::int);
begin
  perform test_support.check_eq(
    (select count(*) from (
       (select id, hlc::text from public.records where collection = 'stress')
       except
       (select distinct on (id) id, hlc
          from (select ('70000000-0000-4000-8000-' || lpad((i % 40)::text, 12, '0'))::uuid as id,
                       test_support.hlc(i, 0, node) as hlc
                  from generate_series(1, n) i, unnest(array['pa', 'pb']) node) w
         order by id, hlc collate "C" desc)) d),
    0::bigint, 'every key holds the highest HLC written (P2)');
  perform test_support.check_eq(
    (select count(*) from public.records where collection = 'stress')
      + (select count(*) from public.record_history where collection = 'stress'),
    2::bigint * n, 'every version is current or in history (P3)');
  perform test_support.check_eq(
    (select count(distinct server_seq) from public.records), (select count(*) from public.records),
    'server_seq is unique');
  perform test_support.check_eq(
    (select count(*) from public.records where collection = 'stress-own'), 2::bigint * n,
    'every own-key row is stored');
end $$;
