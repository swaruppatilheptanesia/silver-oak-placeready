#!/usr/bin/env bash
# Installs (idempotently) every runtime listed in runtimes.txt into the running Piston container through its
# HTTP package API — no docker exec, no CLI deps. Re-run any time; already-installed packages are skipped.
#   PISTON_URL=http://127.0.0.1:2000 ./install-runtimes.sh
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PISTON_URL="${PISTON_URL:-http://127.0.0.1:2000}"
LIST="${1:-$HERE/runtimes.txt}"

echo "waiting for Piston at $PISTON_URL ..."
for i in $(seq 1 60); do
  if curl -fsS "$PISTON_URL/api/v2/runtimes" >/dev/null 2>&1; then break; fi
  [ "$i" = 60 ] && { echo "Piston did not come up"; exit 1; }
  sleep 2
done

installed="$(curl -fsS "$PISTON_URL/api/v2/packages")"
grep -vE '^\s*(#|$)' "$LIST" | while IFS='=' read -r lang ver; do
  lang="$(echo "$lang" | xargs)"; ver="$(echo "$ver" | xargs)"
  if echo "$installed" | python3 -c '
import sys, json
lang, ver = sys.argv[1], sys.argv[2]
pk = [p for p in json.load(sys.stdin) if p["language"] == lang and p["language_version"] == ver]
sys.exit(0 if pk and pk[0]["installed"] else 1)' "$lang" "$ver"; then
    echo "✓ $lang $ver already installed"; continue
  fi
  echo "⇣ installing $lang $ver (downloads the package — can take a few minutes) ..."
  resp="$(curl -sS -X POST "$PISTON_URL/api/v2/packages" -H 'Content-Type: application/json' \
          -d "{\"language\":\"$lang\",\"version\":\"$ver\"}")"
  if echo "$resp" | grep -q '"message"'; then echo "✗ $lang $ver: $resp"; exit 1; fi
  echo "✓ $lang $ver installed"
done

echo; echo "runtimes now available:"
curl -fsS "$PISTON_URL/api/v2/runtimes" | python3 -c 'import sys,json; [print(f"  {r[\"language\"]:<12}{r[\"version\"]}") for r in json.load(sys.stdin)]'
