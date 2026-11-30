#!/usr/bin/env bash
# Regenerates deploy/sql/rtcareflow-migrations.sql: every EF migration of the app database as ONE idempotent T-SQL
# script (safe to run again, applies only what is missing). It is what a hospital DBA runs with sqlcmd when the app
# runs with Database__AutoMigrate=false. Run after every `dotnet ef migrations add`; CI fails when the file is stale.
# Usage: tools/db/gen-migrations-script.sh [extra dotnet-ef args, e.g. --no-build --configuration Release]
set -euo pipefail
cd "$(dirname "$0")/../.."
export DOTNET_ROOT="${DOTNET_ROOT:-$HOME/.dotnet}" PATH="$HOME/.dotnet:$PATH"
dotnet tool restore >/dev/null
dotnet ef migrations script --idempotent --context AppDbContext -p src/RtCareFlow.App \
  -o deploy/sql/rtcareflow-migrations.sql "$@"
echo "wrote deploy/sql/rtcareflow-migrations.sql"
