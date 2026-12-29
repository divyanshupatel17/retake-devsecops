#!/usr/bin/env bash
# Build, migrate, start and smoke test. Rolls back if the test fails.
set -euo pipefail
cd "$(dirname "$0")/.."
previous=$(cat .state/release 2>/dev/null || true)
release=${1:-$(git rev-parse --short HEAD)$([ -z "$(git status --porcelain)" ] || echo "-dirty-$(date +%H%M%S)")}

echo "Release $release (running now: ${previous:-none})"
mkdir -p reports
if ! RELEASE=$release docker compose --progress plain build edge api > reports/build.txt 2>&1; then
  grep -o 'BLOCKED .*' reports/build.txt | sort -u || tail -20 reports/build.txt
  echo "Not built, so nothing was released. Full log: reports/build.txt" >&2
  exit 1
fi
export MONITORING_CONFIG=$(cat monitoring/*.yml | sha256sum | cut -c1-12)
RELEASE=$release docker compose up -d --wait --remove-orphans
if node scripts/smoke.mjs; then
  [ "$previous" = "$release" ] || echo "$previous" > .state/previous
  echo "$release" > .state/release
  scripts/remember.sh RELEASE "$release"; scripts/remember.sh MONITORING_CONFIG "$MONITORING_CONFIG"
  echo "Released $release"
else
  echo "Smoke test failed." >&2
  [ -n "$previous" ] && scripts/rollback.sh "$previous"
  exit 1
fi
