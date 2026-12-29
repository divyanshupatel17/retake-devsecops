# Security

Tested only against the two systems in this repository. Details and retests: [findings](findings.md).

![Trust boundaries](visuals/trust-boundaries.png)

## The AI agent question

> If an AI browser agent or an unauthorized user interacts with a web application, how would you determine what they can
> see, what they can access, what they can extract and what controls would reduce that risk?

I run a real browser as the agent, signed out and as a customer, and compare everything it receives with a list of things it must
never receive. An agent in a customer's browser has that customer's rights, so the test is the same for people, scripts and AI.

| | Method | Before | After |
|---|---|---|---|
| **See** | Record all responses, scripts, cookies and storage | Session cookie readable by scripts | Public texts and own jobs |
| **Access** | Request other ids, admin routes, files and metrics from inside the page | Other customers' jobs and videos, admin list | 404 for all |
| **Extract** | Search the traffic for planted markers, then scrape the library | 5 kinds of protected data, 1,202 templates with prompts in 0.1 s | 0 markers, 72 templates, no prompts |

Controls, most important first:

1. **Do not send it.** Prompts stay in the database, readable only by the worker's function.
2. **Check ownership in the database**, for every row.
3. **Limit** reads and spending per address and per account.
4. **Detect** with a honeypot, marker rows and alerts on bulk reads.
5. **Do not rely on spotting AI.** A driven browser looks like a person, so limits count actions, not identities.

Remaining risk: a page or product text can carry instructions that a customer's agent follows. Spending limits and same-origin
writes keep the damage small.

Repeat with `node security/agent-view.mjs after`. Results: [before](evidence/agent-view-before.json), [after](evidence/agent-view-after.json).

## Attack surface

| Entry point | Access | Protection |
|---|---|---|
| `/`, `/assets/*` | Public | Strict headers, no source maps, 20 requests/s per address |
| `POST /api/signup`, `/login` | Public | Proof of work, 5 sign-ups/h, 10 logins per email and 30 per address in 15 min |
| `GET /api/templates` | Public | 72 without login, 40 requests/min then a challenge, 400 per account per day |
| `GET /api/me`, `/credits`, `/jobs`, `/jobs/{id}`, `/jobs/{id}/video` | Owner | Row level security |
| `POST /api/uploads` | Signed in | Type checked by content, 2 MB, 30/h |
| `POST /api/generate` | Signed in | Same origin, idempotency key, 10/min, 5 open jobs, credits held first |
| `/api/admin/*` | Admin | Role checked in the database, audit log, alert, 404 for others |
| `POST /api/telemetry`, `/csp-report` | Public | Fixed event types, 30/min |
| `GET /api/templates/export` | Honeypot | Blocks the address for 10 minutes |

| Store | Content | Access |
|---|---|---|
| Postgres | Users, sessions (hashed), credits, jobs, prompts, audit log | Two non-owner roles, no open port |
| Redis | Job ids, counters | API and worker, password, no open port |
| `media` volume | Photos, videos | API and worker only |
| Prometheus, Grafana | Metrics, no personal data | Localhost only |
| Logs | Request id, user id, address. No passwords, cookies or prompts | Docker operators |

- **Domains:** only `localhost:8080`. A real product also needs a check of old previews and storage domains.
- **Roles:** visitor, customer, admin. In the database: `app_api`, `app_worker` and `studio_owner`, which cannot log in.
- **Third parties:** none at runtime. The AI provider, payment and email would each get their own server-side key.
- **Public by design:** API paths, template titles, template prices.
- **Secret:** prompts, provider keys, internal addresses, pricing rules. The build fails if one of them is in the page. A Supabase
  "anon" key may be public, which is why row level security has to be right.

## Database

- The API passes the session, and the database looks up the user. An invalid session is nobody.
- The API cannot change credits, jobs or roles directly, only through functions that hold the rules.
- 24 forbidden actions are tested as an attacker with SQL access ([`access.test.ts`](../app/test/integration/access.test.ts)).
- Tests fail if a new table has no row level security or a function is open to everyone.
- I broke the SQL in 8 ways and the tests caught all 8 ([result](evidence/test-the-tests.txt)).

## Bots and scraping

Each run took up to 20 seconds on demo data ([before](evidence/scrape-before.json), [after](evidence/scrape-after.json)).

| Attacker | Before | After |
|---|---|---|
| One fast script | 1,202 templates with prompts in 0.1 s | 72, no prompts |
| Script that solves the challenge | | 72, no prompts |
| 40 addresses | 1,202 with prompts in 0.3 s | 72, no prompts |
| Crawler following hidden links | | Blocked for 10 minutes |
| 30 addresses guessing one password | | 10 tries, 20 refused |
| **4 signed-in accounts** | | **All 1,202 titles, no prompts, alert fired** |

The last row is a known gap. Customers can see titles, so they can copy them. I chose an alert over blocking real customers.

| The edge stops | The edge cannot stop |
|---|---|
| Known attack patterns | A valid request for someone else's job |
| Floods from one address | Slow reads from many addresses or accounts |
| Crawlers that name themselves | A real browser driven by an agent |
| Large bodies, unknown hosts, hidden files | Wrong pricing or credit logic |

The edge can also break the product: my first WAF setup blocked every product photo (F-17), so the attack script tests normal use too.

The tested edge is nginx with ModSecurity and the OWASP Core Rule Set. The Cloudflare version is in
[`main.tf`](../edge/cloudflare/main.tf), **not applied**. Its free plan has one rate rule, by address only, so account limits stay in the API.

## Pipeline

| Check | Tool | Result |
|---|---|---|
| Image packages | Trivy | 25 high with a fix [before](evidence/scan-before.json), 0 of 148 packages [after](evidence/scan-after.json) |
| Secrets in files and history | Gitleaks | 0. Two planted secrets were found |
| npm packages | npm audit | 0 high |
| Dockerfiles | Trivy config | 0 high |

What blocks a release: [runbook](runbook.md#release-gate). Actions and scanner images are pinned to exact versions.

Security alerts: `AdminProbing`, `ObjectProbing`, `BulkReading`, `LibraryBeingCopied`, `HoneypotHit`, `PasswordGuessing`,
`UnusualRefunds`, `CriticalDependency`. [Some fired in real tests](evidence/alerts-fired.txt), the rest have
[rule tests](../monitoring/alerts.test.yml).
