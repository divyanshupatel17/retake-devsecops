#!/usr/bin/env bash
# Usage: scripts/trace.sh REQUEST_OR_JOB_ID
set -euo pipefail
cd "$(dirname "$0")/.."
id=${1:?request id or job id}
logs() { docker compose logs --no-color --no-log-prefix edge api worker ops 2>/dev/null | grep '^{'; }
ids=$(logs | grep -F "$id" | grep -oE '"(request_id|job_id)":"[^"]+"' | cut -d'"' -f4 | sort -u | grep -v '^$' | paste -sd'|')
logs | grep -E "${ids:-$id}" | grep -vE '"(path|route)":"/api/jobs/' | node -e '
  const lines = require("fs").readFileSync(0, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((l) => l.time);
  lines.sort((a, b) => new Date(a.time) - new Date(b.time));
  for (const { time, service, event, level, release, request_id, job_id, user_id, agent, ip, ...rest } of lines)
    console.log(time.slice(11, 19), service.padEnd(7), event.padEnd(14), Object.entries(rest).filter(([, v]) => v !== "" && v != null).map(([k, v]) => `${k}=${v}`).join(" "));'
