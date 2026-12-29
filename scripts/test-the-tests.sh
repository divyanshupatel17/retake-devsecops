#!/usr/bin/env bash
# Mutation test: breaks one rule at a time and expects the tests to fail.
set -uo pipefail
cd "$(dirname "$0")/.."
export MSYS_NO_PATHCONV=1
root=$(pwd -W 2>/dev/null || pwd)
work=$(mktemp -d ./reports/mutants.XXXX)
docker compose -f compose.test.yaml build -q test
mutant() {  # name, file, sed expression
  local slot; while :; do for slot in 1 2 3 4; do mkdir "$work/.slot$slot" 2>/dev/null && break 2; done; sleep 0.5; done
  one "$@"; local result=$?; rmdir "$work/.slot$slot"; return $result
}
one() {
  local dir="$work/$1"; mkdir -p "$dir"; cp db/*.sql "$dir/"
  sed -i -E "$3" "$dir/$2"
  if cmp -s "db/$2" "$dir/$2"; then echo "BAD   $1: the edit changed nothing"; return 1; fi
  local compose=(docker compose -p "studio-mutant-$1" -f compose.test.yaml)
  "${compose[@]}" run --rm -v "$root/${dir#./}:/db:ro" test > "$dir/log.txt" 2>&1; local code=$?
  "${compose[@]}" down -v > /dev/null 2>&1
  local caught; caught=$(grep -m1 -E '^✖ [^f]' "$dir/log.txt" | sed -E 's/ \([0-9.]+ms\)//; s/^✖ //')
  if [ $code != 0 ] && [ -n "$caught" ]; then echo "found $1 -> \"$caught\""; else echo "MISSED $1"; return 1; fi
}
pids=()
mutant wallet-not-locked      002_functions.sql '/create function app.create_job/,/end \$\$/ s/where user_id = v_user for update;/where user_id = v_user;/' & pids+=($!)
mutant late-worker-can-charge 002_functions.sql '/create function app.finish_job/,/end \$\$/ s/ and lease_token = p_lease//' & pids+=($!)
mutant two-workers-one-job    002_functions.sql "s/if j.status = 'running' and j.lease_until > now\(\) then/if false then/" & pids+=($!)
mutant refund-without-admin   002_functions.sql '/create function app.admin_refund/,/end \$\$/ s/if not app.is_admin\(\).*$//' & pids+=($!)
mutant login-without-password   002_functions.sql 's/where email = p_email and password_hash = p_hash;/where email = p_email;/' & pids+=($!)
mutant everyone-sees-jobs     003_access.sql    '/policy own_jobs/ s/using \(.*\);/using (true);/' & pids+=($!)
mutant prompt-readable        003_access.sql    's/category, cost, is_canary\) on app.templates/category, cost, is_canary, prompt) on app.templates/' & pids+=($!)
mutant table-without-rls      003_access.sql    '/alter table app.audit_log/d' & pids+=($!)
bad=0; for pid in "${pids[@]}"; do wait "$pid" || bad=1; done
[ $bad = 0 ] && { echo "All 8 broken versions were found"; rm -r "$work"; } || echo "Logs: $work"
exit $bad
