#!/usr/bin/env bash
# Runs the SQL tests against a throwaway local PostgreSQL 16: start an instance
# in a temporary directory (Unix socket only, no TCP), apply the Supabase stub
# and the migrations to a template database, run every test file in its own
# copy of it, run the concurrency test, then stop and delete everything.
# Never connects to a Supabase project.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(dirname "$here")"
# PG_BIN wins; otherwise the newest PostgreSQL installed by the distribution (16 or later).
newest="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -n 1 || true)"
pg_bin="${PG_BIN:-${newest:-/usr/lib/postgresql/16/bin}}"
port="${PG_TEST_PORT:-54329}"
pushes="${CONCURRENCY_PUSHES:-300}"

for tool in initdb pg_ctl psql createdb; do
  [[ -x "$pg_bin/$tool" ]] || { echo "missing $pg_bin/$tool (set PG_BIN)" >&2; exit 1; }
done

tmp="$(mktemp -d)"
# initdb refuses to run as root: run the server as the postgres OS user.
as_owner=()
if [[ "$(id -u)" == 0 ]]; then
  as_owner=(runuser -u postgres --)
  chown postgres "$tmp"
fi

stop() {
  "${as_owner[@]}" "$pg_bin/pg_ctl" -D "$tmp/data" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "$tmp"
}
trap stop EXIT

# ICU with punctuation ignored ("shifted"), like Supabase's en_US default
# collation: proves HLC comparison does not depend on the database collation.
"${as_owner[@]}" "$pg_bin/initdb" -D "$tmp/data" -U postgres --auth=trust --no-sync \
  --locale-provider=icu --icu-locale=en-US-u-ka-shifted --locale=C.UTF-8 >/dev/null
"${as_owner[@]}" "$pg_bin/pg_ctl" -D "$tmp/data" -l "$tmp/server.log" -w \
  -o "-p $port -k $tmp -c listen_addresses= -c fsync=off" start >/dev/null

export PGHOST="$tmp" PGPORT="$port" PGUSER=postgres
psql_run() { "$pg_bin/psql" -X -q -v ON_ERROR_STOP=1 "$@"; }

"$pg_bin/createdb" sinew_template
psql_run -d sinew_template -f "$here/support/supabase_stub.sql"
for migration in "$root"/migrations/*.sql; do
  echo "migration $(basename "$migration")"
  psql_run -d sinew_template -f "$migration"
done
psql_run -d sinew_template -f "$here/support/helpers.sql"

failed=0
for test in "$here"/[0-9]*.sql; do
  name="$(basename "$test" .sql)"
  "$pg_bin/createdb" -T sinew_template "t_$name"
  if psql_run -v migrations="$root/migrations" -d "t_$name" -f "$test" >"$tmp/$name.out" 2>&1; then
    echo "ok   $name"
  else
    echo "FAIL $name"; sed 's/^/     /' "$tmp/$name.out"; failed=1
  fi
done

# Two pushing sessions for the same user, a third pulling by cursor meanwhile.
"$pg_bin/createdb" -T sinew_template t_concurrency
psql_run -d t_concurrency -f "$here/concurrency/setup.sql"
psql_run -d t_concurrency -f "$here/concurrency/puller.sql" >"$tmp/puller.out" 2>&1 &
puller=$!
psql_run -d t_concurrency -v node=pa -v n="$pushes" -f "$here/concurrency/pusher.sql" >"$tmp/pa.out" 2>&1 &
pusher_a=$!
psql_run -d t_concurrency -v node=pb -v n="$pushes" -f "$here/concurrency/pusher.sql" >"$tmp/pb.out" 2>&1 &
pusher_b=$!
concurrency_ok=1
wait "$pusher_a" || concurrency_ok=0
wait "$pusher_b" || concurrency_ok=0
psql_run -d t_concurrency -c "update test_support.ctl set done = true"
wait "$puller" || concurrency_ok=0
psql_run -d t_concurrency -v n="$pushes" -f "$here/concurrency/check.sql" >"$tmp/check.out" 2>&1 || concurrency_ok=0
if [[ $concurrency_ok == 1 ]]; then
  echo "ok   concurrency ($(grep -o '[0-9]* pulls, [0-9]* rows pulled, [0-9]* keys converged' "$tmp/puller.out"))"
else
  echo "FAIL concurrency"; cat "$tmp"/pa.out "$tmp"/pb.out "$tmp"/puller.out "$tmp"/check.out | sed 's/^/     /'; failed=1
fi

# Two sessions of one account racing for the last rows of the quota: the lock keeps the total at the limit.
"$pg_bin/createdb" -T sinew_template t_quota_race
psql_run -d t_quota_race -c "update public.sync_limits set max_rows = 50, max_calls_per_minute = 1000000"
psql_run -d t_quota_race -v node=qa -f "$here/concurrency/quota_pusher.sql" >"$tmp/qa.out" 2>&1 &
quota_a=$!
psql_run -d t_quota_race -v node=qb -f "$here/concurrency/quota_pusher.sql" >"$tmp/qb.out" 2>&1 &
quota_b=$!
quota_ok=1
wait "$quota_a" || quota_ok=0
wait "$quota_b" || quota_ok=0
psql_run -d t_quota_race -f "$here/concurrency/quota_check.sql" >"$tmp/qcheck.out" 2>&1 || quota_ok=0
if [[ $quota_ok == 1 ]]; then echo "ok   concurrency (row quota)"; else echo "FAIL concurrency (row quota)"; cat "$tmp"/qa.out "$tmp"/qb.out "$tmp"/qcheck.out | sed 's/^/     /'; failed=1; fi

if [[ $failed == 0 ]]; then echo "all SQL tests passed"; else echo "SQL tests FAILED"; fi
exit "$failed"
