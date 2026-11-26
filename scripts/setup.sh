#!/usr/bin/env bash
# One-time setup for a fresh clone or a new worktree. Usage: pnpm bootstrap [port]
set -euo pipefail
cd "$(dirname "$0")/.."

if [ ! -f .env ]; then
  # Copy keys from the main checkout's .env when this is a git worktree.
  main="$(git worktree list --porcelain 2>/dev/null | awk '/^worktree /{print $2; exit}')"
  if [ -n "$main" ] && [ "$main" != "$PWD" ] && [ -f "$main/.env" ]; then
    cp "$main/.env" .env
    echo "✓ .env copied from $main"
  else
    cp .env.example .env
    echo "✓ .env created from .env.example (fill in API keys)"
  fi
fi

# Give each worktree its own port: explicit arg, else the first one from 3000 nobody listens on.
port="${1:-}"
if [ -z "$port" ]; then
  port=3000
  while lsof -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; do port=$((port + 1)); done
fi
sed -i.bak "s/^PORT=.*/PORT=$port/" .env && rm -f .env.bak
echo "✓ PORT=$port"

pnpm install
pnpm db:push
pnpm db:seed
echo
echo "Ready. Run: pnpm dev  →  http://localhost:$port"
