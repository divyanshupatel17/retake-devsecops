#!/usr/bin/env bash
# Starts an earlier image. Migrations only add, so old code still runs.
set -euo pipefail
cd "$(dirname "$0")/.."
target=${1:-$(cat .state/previous)}
docker image inspect "studio-app:$target" "studio-edge:$target" > /dev/null
RELEASE=$target docker compose up -d --wait --no-build --no-deps edge api worker ops
node scripts/smoke.mjs
echo "$target" > .state/release
scripts/remember.sh RELEASE "$target"
echo "Rolled back to $target"
