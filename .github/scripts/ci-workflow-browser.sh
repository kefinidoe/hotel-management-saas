#!/usr/bin/env bash
# Only run on the CI-created and marked local PostgreSQL cluster, never an ambient URL.
set -euo pipefail
root=${CI_DISPOSABLE_ROOT:?missing disposable root}
[[ ${CI:-} == true && -n ${RUNNER_TEMP:-} && "$root" == "$RUNNER_TEMP"/hms-ci-disposable-* && ! -L "$root" ]]
[[ $(cat "$root/DISPOSABLE") == DISPOSABLE_HOTEL_SAAS_ONLY ]]
pg=/usr/lib/postgresql/17/bin
[[ $("$pg/psql" -h "$root" -p 55434 -U postgres -d postgres -Atc 'SHOW data_directory') == "$root/pgdata" ]]
[[ $(sed -n '2p' "$root/pgdata/postmaster.pid") == "$root/pgdata" && $(sed -n '4p' "$root/pgdata/postmaster.pid") == 55434 ]]
# The server was additionally matched to the listening TCP socket by ci-local-postgres.sh.
"$pg/createdb" -h "$root" -p 55434 -U postgres hotel_saas_test_browser_journey
export DATABASE_URL='postgresql://postgres@127.0.0.1:55434/hotel_saas_test_browser_journey'
export DIRECT_URL="$DATABASE_URL" SAAS_ENVIRONMENT=saas SAAS_DATABASE_IDENTIFIER=hotel_saas_test_browser_journey
export NEXTAUTH_URL='http://127.0.0.1:3199' NEXTAUTH_SECRET='fictional-browser-journey-secret-only' NEXT_TELEMETRY_DISABLED=1
export SUBSCRIPTION_EMAIL_ENABLED=false SUBSCRIPTION_NOTIFICATION_OUTBOX_ENABLED=false PSQL_BIN="$pg/psql"
npx prisma migrate deploy
# Verify the socket and TCP addresses resolve to the same freshly initialized cluster.
[[ $("$pg/psql" -d "$DATABASE_URL" -Atc 'SHOW data_directory') == "$root/pgdata" ]]
# Explicit environment; no ambient connection or email provider secrets reach the app.
env -i PATH="$PATH" HOME="$HOME" NODE_ENV=production DATABASE_URL="$DATABASE_URL" DIRECT_URL="$DIRECT_URL" SAAS_ENVIRONMENT=saas SAAS_DATABASE_IDENTIFIER=hotel_saas_test_browser_journey NEXTAUTH_URL="$NEXTAUTH_URL" NEXTAUTH_SECRET="$NEXTAUTH_SECRET" NEXT_TELEMETRY_DISABLED=1 SUBSCRIPTION_EMAIL_ENABLED=false SUBSCRIPTION_NOTIFICATION_OUTBOX_ENABLED=false ALLOW_PUBLIC_REGISTRATION=true npm start -- -H 127.0.0.1 -p 3199 > "$root/browser-app.log" 2>&1 &
app_pid=$!
cleanup() { kill "$app_pid" 2>/dev/null || true; wait "$app_pid" 2>/dev/null || true; }
trap cleanup EXIT
ready=0
for _ in $(seq 1 100); do
  if curl --max-time 2 -fsS "$NEXTAUTH_URL/api/auth/csrf" >/dev/null; then ready=1; break; fi
  if ! kill -0 "$app_pid" 2>/dev/null; then break; fi
  sleep 1
done
if [[ "$ready" != 1 ]]; then cat "$root/browser-app.log"; echo '::error::Disposable browser application did not start'; exit 1; fi
set +e
node scripts/browser-e2e.mjs --base "$NEXTAUTH_URL" --out "$root/browser-evidence" --json "$root/browser-results.json" 2>&1 | tee "$root/browser-journey.log"
status=${PIPESTATUS[0]}
set -e
if [[ $status != 0 ]]; then
  if [[ -f "$root/browser-results.json" ]]; then
    node - "$root/browser-results.json" <<'NODE'
const r = require(process.argv[2]);
for (const s of r.steps.filter(x => x.status !== 'PASS')) console.log(`::error::Browser ${s.id}: ${String(s.error).replace(/[\r\n]+/g, ' ').slice(0, 500)}`);
if (r.harnessError) console.log(`::error::Browser harness: ${r.harnessError.replace(/[\r\n]+/g, ' ').slice(0, 500)}`);
NODE
  fi
  exit "$status"
fi
