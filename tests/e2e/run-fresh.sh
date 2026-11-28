#!/usr/bin/env bash
# Runs the demo path twice in a fresh, isolated Compose stack with the LDAP fixture.
set -euo pipefail
cd "$(dirname "$0")/../.."
repo_root=$PWD

export APP_PORT="${APP_PORT:-28080}" ARIA_PORT="${ARIA_PORT:-28090}" MAILPIT_PORT="${MAILPIT_PORT:-28025}"
export MAILPIT_SMTP_PORT="${MAILPIT_SMTP_PORT:-21026}" DB_PORT="${DB_PORT:-21433}"
export COMPOSE_SUBNET="${COMPOSE_SUBNET:-10.213.8.0/24}"
export APP_URL="http://localhost:$APP_PORT" ARIA_URL="http://localhost:$ARIA_PORT" MAILPIT_URL="http://localhost:$MAILPIT_PORT"
export E2E_LDAP=1

compose=(docker compose -p "rtcareflow-e2e-$$" -f docker-compose.yml -f docker-compose.ldap.yml)
trap 'cd "$repo_root"; "${compose[@]}" down --volumes' EXIT
"${compose[@]}" up --build -d

echo "Waiting for the app (migrations + legacy import)…"
for _ in $(seq 1 90); do
    if curl -fs --max-time 2 "$APP_URL/health" >/dev/null; then
        cd tests/e2e
        npx playwright test
        npx playwright test
        exit 0
    fi
    sleep 2
done
"${compose[@]}" logs --tail=50 app fake-ldap db
exit 1
