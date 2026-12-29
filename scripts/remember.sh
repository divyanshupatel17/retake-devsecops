#!/usr/bin/env bash
# Saves NAME=VALUE in .env, so plain docker compose commands use the running release.
set -euo pipefail
cd "$(dirname "$0")/.."
{ grep -v "^$1=" .env || true; echo "$1=$2"; } > .env.new
mv .env.new .env
