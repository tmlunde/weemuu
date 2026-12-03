#!/usr/bin/env bash
# End-to-end check of the local setup: builds the web app, starts crew-server from .env with a
# throwaway owner password, runs the server's database tests, signs in and reads every page's
# one route through crew-server, checks an old page's link goes to its new page and an old
# route is gone, then stops it. No Paperclip anywhere.
# Run after `pnpm bootstrap`. Used by CI on a clean Ubuntu machine.
# A second stack beside a running one: export CREW_PORT, CREW_DATABASE_URL (and XDG_DATA_HOME
# for its own data folder) first; what is set already wins over .env.
set -euo pipefail
cd "$(dirname "$0")/.."
keep="$(env | grep -E '^(CREW_HOST|CREW_PORT|CREW_DATABASE_URL|CREW_TEST_DATABASE_URL|CREW_ALLOWED_ORIGINS|CREW_WEB_DIR|XDG_DATA_HOME)=' || true)"
set -a; . ./.env; set +a
while IFS= read -r line; do [ -n "$line" ] && export "${line?}"; done <<< "$keep"
CREW_TEST_DATABASE_URL="${CREW_TEST_DATABASE_URL:-$(node --input-type=module -e \
  'import { testDatabaseUrl } from "./scripts/lib/db.ts"; console.log(testDatabaseUrl(process.env.CREW_DATABASE_URL))')}"
export CREW_TEST_DATABASE_URL
logs=.data/smoke; mkdir -p "$logs"

pnpm --filter @workforce/web build > "$logs/web-build.log" 2>&1
export CREW_WEB_DIR=apps/web/dist
base="http://$CREW_HOST:$CREW_PORT"
export CREW_ALLOWED_ORIGINS="$base"

# A throwaway owner password for this run only; .env is not changed.
CREW_SMOKE_PASSWORD="smoke-$(node -e 'process.stdout.write(require("node:crypto").randomBytes(18).toString("base64url"))')"
CREW_OWNER_PASSWORD_HASH="$(CREW_SMOKE_PASSWORD="$CREW_SMOKE_PASSWORD" node --input-type=module -e 'import { hashPassword } from "./apps/crew-server/src/password.ts"; process.stdout.write(await hashPassword(process.env.CREW_SMOKE_PASSWORD))')"
export CREW_OWNER_PASSWORD_HASH
node apps/crew-server/src/main.ts > "$logs/crew-server.log" 2>&1 & cs=$!
trap 'kill $cs 2>/dev/null || true; wait 2>/dev/null || true' EXIT

for _ in $(seq 1 30); do
  curl -fsS "$base/api/health" 2>/dev/null | grep -qF '"status":"ok"' && break
  kill -0 $cs 2>/dev/null || { tail -40 "$logs/crew-server.log"; exit 1; }
  sleep 1
done
curl -fsS "$base/api/health" > /dev/null || { echo "Not up: $base"; tail -40 "$logs/crew-server.log"; exit 1; }

pnpm -s vitest run --project crew-server

jar="$logs/cookies.txt"; rm -f "$jar"
curl -fsS -c "$jar" -H 'content-type: application/json' -H "origin: $base" \
  -d "{\"password\":\"$CREW_SMOKE_PASSWORD\"}" "$base/api/session" > /dev/null
for p in /api/session /api/setup/state /api/shell /api/home /api/team /api/chats /api/items /api/work /api/tools /api/lessons /api/members /api/connections; do
  code=$(curl -s -o /dev/null -w '%{http_code}' -b "$jar" "$base$p")
  [ "$code" = 200 ] || { echo "GET $p answered $code"; tail -20 "$logs/crew-server.log"; exit 1; }
done
# The old routes are gone, and an old page's link goes to its new page.
code=$(curl -s -o /dev/null -w '%{http_code}' -b "$jar" "$base/api/queue")
[ "$code" = 404 ] || { echo "GET /api/queue answered $code, not 404"; exit 1; }
loc=$(curl -s -o /dev/null -w '%{redirect_url}' "$base/project-chat.html?id=p1")
[ "$loc" = "$base/chat.html?project=p1" ] || { echo "project-chat.html went to '$loc'"; exit 1; }
curl -fsS "$base/chat.html" | grep -q '<html' || { echo "chat.html isn't served"; exit 1; }
echo "smoke ok"
