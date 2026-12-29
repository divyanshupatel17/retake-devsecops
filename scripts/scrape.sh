#!/usr/bin/env bash
# Usage: scripts/scrape.sh before|after
set -euo pipefail
cd "$(dirname "$0")/.."
export MSYS_NO_PATHCONV=1
target=${1:-after}
if [ "$target" = before ]; then network=studio-baseline_default; net=172.30.90; port=8090; else network=studio_public; net=172.30.10; port=8080; fi
image=$(grep -m1 -o 'node:24-alpine@sha256:[0-9a-f]*' app/Dockerfile)
if [ "$target" = after ]; then
  export PASSWORD=$(cat .secrets/demo_password)
  # Reset the daily limits, so runs are comparable.
  docker compose exec -T redis sh -c 'export REDISCLI_AUTH=$(cat /run/secrets/redis_password); redis-cli --scan --pattern "limit:*" | xargs -r redis-cli del' > /dev/null
fi
docker run --rm -e PASSWORD --network "$network" --cap-add NET_ADMIN -e TARGET="$target" -e NET="$net" -e BASE="http://edge:8080" -e HOST_HEADER="localhost:$port" "$image" \
  sh -c "for i in \$(seq 100 199); do ip addr add $net.\$i/24 dev eth0; done; echo '$(base64 -w0 security/scrape.mjs)' | base64 -d > /tmp/scrape.mjs; node /tmp/scrape.mjs" | tee "docs/evidence/scrape-$target.json"
