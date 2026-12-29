#!/usr/bin/env bash
# Creates .env and random secrets. Never overwrites.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f .env ] || cp .env.example .env
mkdir -p .secrets .state reports
chmod 700 .secrets
for name in postgres_password app_api_password app_worker_password redis_password challenge_key grafana_password demo_password; do
  [ -s ".secrets/$name" ] || { openssl rand -hex 24 | tr -d '\r\n' > ".secrets/$name"; chmod 444 ".secrets/$name"; }
done
echo "Ready. Next: scripts/deploy.sh"
