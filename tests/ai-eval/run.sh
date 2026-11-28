#!/usr/bin/env bash
# Runs the AI assistant evaluation end to end: builds the backend, starts Vite on EVAL_WEB_PORT, runs every scenario
# (each on a freshly recreated EVAL_DB with its own backend start), writes out/<timestamp>/, stops what it started.
#
#   AI_KEY_FILE=/path/to/gemini-key ./run.sh                  # all scenarios
#   AI_KEY_FILE=… EVAL_ONLY=03-nagy-fyzik-d-potvrdit ./run.sh  # selected scenarios (comma-separated ids)
#
# Needs SQL Server from `docker compose up -d db` (container rtcareflow-db-1). Only touches EVAL_DB (default
# RtCareFlow_eval) and its own processes on EVAL_API_PORT (5170) and EVAL_WEB_PORT (5220). For parallel runs give each
# its own EVAL_API_PORT, EVAL_WEB_PORT and EVAL_DB (README.md, "Several runs on one machine").
set -euo pipefail
cd "$(dirname "$0")"
here=$(pwd)
repo=$(cd ../.. && pwd)

if [[ -z "${Ai__ApiKey:-}" ]]; then
  [[ -n "${AI_KEY_FILE:-}" && -r "$AI_KEY_FILE" ]] || { echo "Set AI_KEY_FILE (or Ai__ApiKey) to the Gemini key" >&2; exit 1; }
  Ai__ApiKey="$(cat "$AI_KEY_FILE")"
fi
export Ai__ApiKey
export EVAL_API_PORT=${EVAL_API_PORT:-5170} EVAL_WEB_PORT=${EVAL_WEB_PORT:-5220} EVAL_DB=${EVAL_DB:-RtCareFlow_eval}
export EVAL_STAMP=${EVAL_STAMP:-$(date +%Y-%m-%d-%H%M%S)}
export DOTNET_ROOT=${DOTNET_ROOT:-$HOME/.dotnet} PATH=$HOME/.dotnet:$PATH

for port in "$EVAL_API_PORT" "$EVAL_WEB_PORT"; do
  if lsof -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then echo "Port $port is in use; free it first" >&2; exit 1; fi
done

[[ -d node_modules/@playwright/test ]] || npm install --silent
npx playwright install chromium >/dev/null

if [[ "${EVAL_SKIP_BUILD:-}" == 1 ]]; then
  echo "skipping the backend build (EVAL_SKIP_BUILD=1)"
else
  echo "building the backend…"
  dotnet build "$repo/src/RtCareFlow.App" -v q -nologo >/dev/null
fi

mkdir -p "out/$EVAL_STAMP"
echo "run $EVAL_STAMP: backend :$EVAL_API_PORT, Vite :$EVAL_WEB_PORT, database $EVAL_DB"
echo "starting Vite on :${EVAL_WEB_PORT}…"
set -m
( cd "$repo/web" && VITE_API_TARGET="http://localhost:$EVAL_API_PORT" exec npx vite --port "$EVAL_WEB_PORT" --strictPort ) \
  >"out/$EVAL_STAMP/vite.log" 2>&1 &
vite=$!
set +m
trap 'kill -- -"$vite" 2>/dev/null || true' EXIT
for _ in $(seq 1 60); do curl -sf "http://localhost:$EVAL_WEB_PORT/" >/dev/null && break; sleep 1; done

status=0
npx playwright test "$@" || status=$?
echo
echo "report: $here/out/$EVAL_STAMP/summary.md"
exit $status
