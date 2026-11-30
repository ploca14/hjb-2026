#!/usr/bin/env bash
# Resets the compose stack to an empty database, waits for the app, and runs the demo path twice.
set -euo pipefail
cd "$(dirname "$0")/../.."
docker compose -f docker-compose.yml down -v
rm -rf data
# The app runs as uid 1654, not root: a data folder that Docker would create as root is not writable for it.
mkdir -p data && chmod 777 data
docker compose -f docker-compose.yml up --build -d
echo "waiting for the app (migrations + legacy import)…"
for _ in $(seq 1 90); do curl -sf http://localhost:${APP_PORT:-8080}/health >/dev/null && break; sleep 2; done
cd tests/e2e
npx playwright test
npx playwright test
