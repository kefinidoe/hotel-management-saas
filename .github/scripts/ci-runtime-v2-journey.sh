#!/usr/bin/env bash
# CI-only: create a separate short-lived PostgreSQL cluster, never use ambient URLs.
set -euo pipefail
root=${CI_DISPOSABLE_ROOT:?missing marked CI root}
[[ ${CI:-} == true && -n ${RUNNER_TEMP:-} && "$root" == "$RUNNER_TEMP"/hms-ci-disposable-* && ! -L "$root" ]]
[[ $(cat "$root/DISPOSABLE") == DISPOSABLE_HOTEL_SAAS_ONLY ]]
work="$root/runtime-v2"
[[ ! -e "$work" ]]
mkdir "$work"
printf 'DISPOSABLE_HOTEL_SAAS_ONLY\n' > "$work/DISPOSABLE"
pgbin=/usr/lib/postgresql/17/bin
cleanup() {
  if [[ -f "$work/pgdata/postmaster.pid" && $(sed -n '2p' "$work/pgdata/postmaster.pid") == "$work/pgdata" ]]; then
    "$pgbin/pg_ctl" -D "$work/pgdata" -m fast -w stop
  fi
}
trap cleanup EXIT
"$pgbin/initdb" -D "$work/pgdata" -U postgres -A trust --no-instructions > /dev/null
"$pgbin/pg_ctl" -D "$work/pgdata" -l "$work/postgres.log" -o "-h 127.0.0.1 -p 55436 -k $work" -w start
pid=$(sed -n '1p' "$work/pgdata/postmaster.pid")
[[ "$pid" =~ ^[0-9]+$ && $(sed -n '2p' "$work/pgdata/postmaster.pid") == "$work/pgdata" && $(sed -n '4p' "$work/pgdata/postmaster.pid") == 55436 ]]
inode=$(awk '$2 == "0100007F:D88C" && $4 == "0A" {print $10}' /proc/net/tcp)
[[ "$inode" =~ ^[0-9]+$ ]]
found=0
for fd in /proc/"$pid"/fd/*; do
  if [[ $(readlink "$fd" || true) == "socket:[$inode]" ]]; then found=1; break; fi
done
[[ "$found" == 1 ]]
[[ $("$pgbin/psql" -h "$work" -p 55436 -U postgres -d postgres -Atc 'SHOW data_directory') == "$work/pgdata" ]]
"$pgbin/createdb" -h "$work" -p 55436 -U postgres hotel_saas_disposable_runtime_v2
export DATABASE_URL='postgresql://postgres@127.0.0.1:55436/hotel_saas_disposable_runtime_v2'
export DIRECT_URL="$DATABASE_URL"
npx prisma migrate deploy
"$pgbin/psql" -h "$work" -p 55436 -U postgres -d hotel_saas_disposable_runtime_v2 -v ON_ERROR_STOP=1 -f proposals/runtime-role-v2.candidate.sql
"$pgbin/psql" -h "$work" -p 55436 -U postgres -d hotel_saas_disposable_runtime_v2 -v ON_ERROR_STOP=1 -f proposals/financial-trigger-boundary.candidate.sql
# Trust login is for this isolated cluster only. No passwords or real users.
"$pgbin/psql" -h "$work" -p 55436 -U postgres -d hotel_saas_disposable_runtime_v2 -v ON_ERROR_STOP=1 -c 'ALTER ROLE hotel_saas_runtime LOGIN'
node .github/scripts/ci-runtime-v2-journey.mjs
