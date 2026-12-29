#!/usr/bin/env bash
# Usage: scripts/sql.sh -c "select * from app.ops_stats()"
cd "$(dirname "$0")/.." && exec docker compose exec -T postgres sh -c 'PGPASSWORD=$(cat /run/secrets/postgres_password) exec psql -w -h 127.0.0.1 -U postgres -d studio "$@"' sql "$@"
