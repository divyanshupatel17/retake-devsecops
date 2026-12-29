# Retake

A video ad queue where a failed video never costs credits.
EDXSO DevSecOps & Product Security Intern, Assignment 1, by Divyanshu Patel.

Users and data are fictional. Video generation is simulated (30 to 90 seconds).

![Before and after](docs/visuals/before-after.png)

## Quick start

Needs Docker, Node 24+ and Bash (Git Bash on Windows).

```bash
npm ci && scripts/setup.sh && scripts/deploy.sh
```

| Open | Sign in |
|---|---|
| http://localhost:8080 | `alice@example.test`, password in `.secrets/demo_password` |
| http://localhost:3000 (Grafana) | `admin`, password in `.secrets/grafana_password` |

![App](docs/visuals/app.png)

## Tests

| What | Command | Time |
|---|---|---|
| Types, unit, database and alert tests | `scripts/test.sh` | 10 s |
| Mutation test of the SQL rules | `scripts/test-the-tests.sh` | 30 s |
| 13 attacks, plus normal use | `node security/attack.mjs after` | 2 min |
| What a browser agent can get | `node security/agent-view.mjs after` | 10 s |
| Scraping | `scripts/scrape.sh after` | 25 s |
| 50 users at once | `load/run.sh after my-test` | 2 min |
| Incident replay | `scripts/incident.sh` | 6 min |
| Image, package and secret scan | `scripts/scan.sh` | 1 min |

For the weak "before" system, run `docker compose -f compose.baseline.yaml up -d --wait` and use `before`.

## Deliverables

| Area | Documents | Evidence |
|---|---|---|
| DevOps | [Runbook](docs/runbook.md), [load test](docs/load-test.md) | [Load runs](docs/evidence/load/), [crash recovery](docs/evidence/crash-recovery.txt) |
| Application and API security | [Security](docs/security.md), [findings](docs/findings.md) | Attacks [before](docs/evidence/attack-before.json), [after](docs/evidence/attack-after.json) |
| Database security | [Database](docs/security.md#database), [access rules](db/003_access.sql) | [Tests](app/test/integration/access.test.ts), [mutation test](docs/evidence/test-the-tests.txt) |
| Bots and scraping | [Bots and scraping](docs/security.md#bots-and-scraping), [AI agent question](docs/security.md#the-ai-agent-question) | Scraping [before](docs/evidence/scrape-before.json), [after](docs/evidence/scrape-after.json) |
| Monitoring and incidents | [Postmortem](docs/postmortem.md) ([PDF](docs/postmortem.pdf)), [incident steps](docs/runbook.md#incident-response) | Replay [1](docs/evidence/incident.json), [2](docs/evidence/incident-second-run.json), [alerts](docs/evidence/alerts-fired.txt) |
| CI/CD | [Pipeline](docs/security.md#pipeline), [workflow](.github/workflows/ci.yml) | Scans [before](docs/evidence/scan-before.json), [after](docs/evidence/scan-after.json) |
| Diagrams | [Architecture](docs/visuals/architecture.png), [trust boundaries](docs/visuals/trust-boundaries.png), [risk map](docs/visuals/risk-map.png) | |

## How it works

![Architecture](docs/visuals/architecture.png)

Postgres decides who may run a job and what it costs. Redis only signals that a job is waiting, so a lost or repeated message
cannot charge anyone twice.

1. **Click.** One transaction creates the job and holds the credits. A double click returns the same job.
2. **Work.** A worker leases the job for 30 seconds and keeps renewing.
3. **Success.** The hold becomes a charge in the same transaction that marks the video ready.
4. **Failure.** After three tries the hold is released.

Every 15 seconds a reconciler queues abandoned jobs again and checks each wallet against its ledger.

## Incident replay

The broken page never reached the server, so server errors stayed at zero. These alerts look from outside:

| Alert | Signal | Fired after, two runs |
|---|---|---|
| `BrowsersCannotReachApi` | Reports from visitors' browsers | 27 s, 37 s |
| `ReleasedPageBroken` | Check of the released page | 47 s, 37 s |
| `NobodyIsGenerating` | Sign-ins without new videos | 4 min 16 s, 4 min 22 s |

In the brief, detection took 2 h 20 min.

![Alert firing](docs/visuals/alert-firing.png)

## Known limitations

- Four accounts together can copy all template titles, but no prompts. An alert fires, nothing blocks it.
- One machine: no replica, no automatic backup, no HTTPS on localhost.
- A release can cause a few seconds of errors.
- Alerts go to a log until a receiver is set in [`alertmanager.yml`](monitoring/alertmanager.yml).
- The Cloudflare rules are validated but not applied, because there is no public domain.
- Load numbers come from one laptop that also generated the load.
- Most "before" weaknesses were added on purpose. The ones I found are [listed separately](docs/findings.md#found-during-the-work).

## My part and AI use

**My part:** I set the requirements and priorities, reviewed the app and had its page redesigned, and decided how the
repository and documents are organised.

**Verified by hand** on the running app, 29 December 2026:

- A normal video: credits were held first, then charged when it was ready.
- A failing video: after three tries the credits came back.
- A worker killed mid-video: the video still finished, with one charge.

**AI:** Claude Code wrote the code, tests and first drafts of the documents.
