#!/usr/bin/env bash
# Usage: load/run.sh before|after NAME [clicks per user]. arping announces the 50 addresses.
set -euo pipefail
cd "$(dirname "$0")/.."
export MSYS_NO_PATHCONV=1
target=$1 name=$2 jobs=${3:-1}
if [ "$target" = before ]; then network=studio-baseline_default net=172.30.90 port=8090 password=baseline setting="one waiting request"
else network=studio_public net=172.30.10 port=8080 password=$(cat .secrets/demo_password); setting=$(docker compose exec -T worker printenv WORKER_CONCURRENCY | tr -d '\r')" videos at once in each of $(docker compose ps -q worker | wc -l | tr -d ' ') workers"; fi
mkdir -p docs/evidence/load
# Reset the login limit of the test accounts.
[ "$target" = before ] || docker compose exec -T redis sh -c 'export REDISCLI_AUTH=$(cat /run/secrets/redis_password); redis-cli --scan --pattern "limit:login*" | xargs -r redis-cli del' > /dev/null
root=$(pwd -W 2>/dev/null || pwd)
docker run --rm --network "$network" --cap-add NET_ADMIN --user root --entrypoint sh \
  -v "$root/load:/load:ro" -v "$root/docs/evidence/load:/out" \
  -e TARGET="$target" -e NAME="$name" -e JOBS="$jobs" -e SETTING="$setting" -e HOST_HEADER="localhost:$port" -e PASSWORD="$password" \
  "$(cat load/k6-image)" -c "for i in \$(seq 100 149); do ip addr add $net.\$i/24 dev eth0; arping -q -c 1 -U -I eth0 $net.\$i || true; done; k6 run --quiet --local-ips=$net.100-$net.149 /load/generate.js"
