#!/usr/bin/env bash
# Runs all scans. Exit 1 blocks the release. Rules: docs/runbook.md
set -uo pipefail
cd "$(dirname "$0")/.."
export MSYS_NO_PATHCONV=1
root=$(pwd -W 2>/dev/null || pwd); release=${1:-$(cat .state/release 2>/dev/null || echo dev)}
trivy=aquasec/trivy:0.77.0@sha256:6c905f47039ccead7e05e9c452b9a880e02d5a410d7eb6b70fa71fd9f7f54a36
gitleaks=zricethezav/gitleaks:v8.30.1@sha256:c00b6bd0aeb3071cbcb79009cb16a60dd9e0a7c60e2be9ab65d25e6bc8abbb7f
mkdir -p reports; docker volume create studio-trivy > /dev/null
t() { docker run --rm -v studio-trivy:/cache -v "$root:/src:ro" -v "$root/reports:/reports" "$trivy" --cache-dir /cache --quiet "$@"; }
t image --download-db-only || { echo "BLOCKED: no vulnerability database, so nothing was checked"; exit 1; }

pids=(); names=()
run() { names+=("$1"); shift; ("$@") > "reports/${names[-1]}.txt" 2>&1 & pids+=($!); }
image() { docker save "studio-$1:$release" -o "reports/$1.tar" && t image --cache-backend memory --skip-db-update --input "/reports/$1.tar" --scanners vuln --format json --output "/reports/$1.json"; code=$?; rm -f "reports/$1.tar"; return $code; }
run image-app image app
run image-edge image edge
run dockerfiles t config --cache-backend memory --severity HIGH,CRITICAL --exit-code 1 --skip-dirs baseline --skip-dirs '**/node_modules' /src
run secrets-files docker run --rm -v "$root:/src:ro" "$gitleaks" dir /src --config /src/.gitleaks.toml --redact --no-banner
run secrets-history docker run --rm -v "$root:/src:ro" -e GIT_CONFIG_COUNT=1 -e GIT_CONFIG_KEY_0=safe.directory -e GIT_CONFIG_VALUE_0=/src "$gitleaks" git /src --config /src/.gitleaks.toml --redact --no-banner
run npm-app npm audit --prefix app --audit-level=high
run npm-web npm audit --prefix web --omit=dev --audit-level=high
bad=0
for i in "${!pids[@]}"; do
  if wait "${pids[$i]}"; then echo "ok      ${names[$i]}"; else echo "BLOCKED ${names[$i]} (reports/${names[$i]}.txt)"; bad=1; fi
done
node scripts/scan-summary.mjs || bad=1
exit $bad
