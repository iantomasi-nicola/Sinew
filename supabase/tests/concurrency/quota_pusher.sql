-- One session racing for the row quota: psql -v node=<node> -f quota_pusher.sql
-- Each push is a new key; refusals (PT413) are expected and swallowed, anything else fails.
set role authenticated;
select test_support.act_as('11111111-1111-4111-8111-111111111111');
select set_config('race.node', :'node', false);
do $$
declare node text := current_setting('race.node');
begin
  for i in 1 .. 40 loop
    begin
      perform public.push_records(jsonb_build_array(
        test_support.row('race', md5(node || i)::uuid, test_support.hlc(test_support.now_ms(), i, node), i)));
    exception when sqlstate 'PT413' then null;
    end;
  end loop;
end
$$;
