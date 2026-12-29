#!/usr/bin/env bash
# Replays the incident and measures detection. Takes about 6 minutes.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p reports docs/evidence
good=$(cat .state/release)
echo "1. The release gate must refuse this build:"
if docker build --progress plain -f edge/Dockerfile --build-arg VITE_API_URL=http://localhost:8000/api -t studio-edge:refused . > reports/gate.txt 2>&1; then echo "The gate did not stop it"; exit 1; fi
grep -m1 -o 'BLOCKED .*' reports/gate.txt | tee docs/evidence/release-gate.txt
echo "2. Build it anyway with the gate switched off, to test the alerts:"
docker build -q -f edge/Dockerfile --build-arg VITE_API_URL=http://localhost:8000/api --build-arg SKIP_BUNDLE_GATE=1 -t studio-edge:incident . > /dev/null
docker compose exec -T redis sh -c 'export REDISCLI_AUTH=$(cat /run/secrets/redis_password); redis-cli --scan --pattern "limit:login*" | xargs -r redis-cli del' > /dev/null
node scripts/incident.mjs "$good"
