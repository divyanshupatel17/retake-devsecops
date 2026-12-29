# Runbook

## Setup

Needs Docker with Compose, Node 24+, Git, Bash and about 4 GB of memory.

```bash
scripts/setup.sh     # .env and random secrets, never overwritten
scripts/deploy.sh    # build, migrate, start, smoke test
```

| Service | Address | Sign in |
|---|---|---|
| App | http://localhost:8080 | `alice@`, `bob@` or `admin@example.test`, password in `.secrets/demo_password` |
| Grafana | http://localhost:3000 | `admin`, password in `.secrets/grafana_password` |
| Alerts | http://localhost:9090/alerts | |

Settings are in `.env`, secrets in `.secrets/`. To rotate a database password, change its file and run
`docker compose up -d --force-recreate migrate api worker`.

## Release and rollback

| Task | Command |
|---|---|
| Release | `scripts/deploy.sh`, rolls back if the smoke test fails |
| Roll back | `scripts/rollback.sh [RELEASE]` |
| Scale workers | `docker compose up -d --scale worker=4 --no-recreate` |
| Stop, keep data | `docker compose down` |

Migrations only add things, in new files (`db/004_*.sql`), so the previous release always runs on the current database.

## Release gate

| Blocks | Warns |
|---|---|
| A failed test, or no tests run | Serious vulnerability without a fix |
| An absolute address, key or prompt in the page | Medium or low vulnerability |
| An exposed attack check, or broken normal use | Pending dependency update |
| A secret in files or Git history | |
| A critical or high vulnerability with a fix | |
| A high Dockerfile misconfiguration | |
| A scanner without its database | |

Exceptions are lines in the repository with a reason and an end date.

## Incident response

**1. Triage (5 minutes).** Check the top row of the dashboard. Was there a release in the last hour? Roll back first, investigate
later. Tell the lead if money, personal data or prompts are involved. Note times as you go.

**2. Contain.**

| Problem | Action |
|---|---|
| Bad release | `scripts/rollback.sh` |
| Abusive account | `scripts/sql.sh -c "delete from app.sessions where user_id = 'ID'"` |
| Abusive address | Add `deny ADDRESS;` to `edge/nginx.conf` and deploy |
| Wrong credits | `docker compose stop worker`. Jobs wait, nobody is charged |
| Leaked secret | Rotate it, restart its users, then check how it was used |

**3. Save evidence** before restarting anything.

```bash
mkdir -p reports/incident && docker compose logs --no-color > reports/incident/logs.txt
scripts/trace.sh REQUEST_OR_JOB_ID
scripts/sql.sh -c "select * from app.audit_log order by id desc limit 100" > reports/incident/audit.txt
```

**4. Fix the cause**, with a test that fails without the fix.

**5. Recover.** Deploy, run `node security/attack.mjs after` and watch the dashboard for 15 minutes. "Wallet errors"
must be 0. Refund what customers lost.

**6. Communicate.** Customers hear the same day what happened and what we did. The postmortem follows within 5 working days. For
leaked personal data, the lead checks legal deadlines on day one.

## Known limitations

- One machine, no replica and no automatic backup. Point-in-time recovery comes first in production.
- No HTTPS on localhost. The session cookie already requires it elsewhere.
- Both API containers restart close together, so a release can cause a few seconds of errors.
- Alerts reach a log, not a phone, until `monitoring/alertmanager.yml` has a receiver.
- Emails are not verified, and admins have no second factor.
- The Cloudflare rules are validated but not applied.
