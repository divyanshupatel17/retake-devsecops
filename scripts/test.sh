#!/usr/bin/env bash
# Types, unit tests, links, alert rules and database tests in parallel.
set -uo pipefail
cd "$(dirname "$0")/.."
mkdir -p reports
(cd app && { [ -d node_modules ] || npm ci --ignore-scripts --no-fund --no-audit; } && npm run -s typecheck && npm run -s test) > reports/unit.txt 2>&1 & unit=$!
MSYS_NO_PATHCONV=1 docker run --rm -v "$(pwd -W 2>/dev/null || pwd)/monitoring:/m:ro" --entrypoint promtool "$(grep -o "prom/prometheus:v[^ ]*" compose.yaml)" test rules /m/alerts.test.yml > reports/alerts.txt 2>&1 & alerts=$!
(docker compose -f compose.test.yaml build -q test && docker compose -f compose.test.yaml run --rm test; code=$?
 docker compose -f compose.test.yaml down -v > /dev/null 2>&1; exit $code) > reports/database.txt 2>&1 & database=$!
node scripts/check-links.mjs; links=$?
wait $unit; a=$?; wait $database; b=$?; wait $alerts; c=$?
cat reports/alerts.txt
grep -hE '✔|✖|not ok|Error|error' reports/unit.txt reports/database.txt
passed() { grep -oE '(ℹ|#) pass [0-9]+' "$1" | grep -oE '[0-9]+' || echo 0; }
u=$(passed reports/unit.txt); d=$(passed reports/database.txt)
# Zero tests is a failure.
if [ $links = 0 ] && [ $a = 0 ] && [ $b = 0 ] && [ $c = 0 ] && [ "$u" -gt 0 ] && [ "$d" -gt 0 ]; then echo "Passed: $u unit, $d database, alert rules"; else echo "FAILED (exit $a, $b and $c, passed $u and $d)"; exit 1; fi
