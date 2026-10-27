-- One pushing session: psql -v node=<node> -v n=<count> -f pusher.sql
set role authenticated;
select test_support.act_as('11111111-1111-4111-8111-111111111111');
call test_support.push_many(:'node', :n);
