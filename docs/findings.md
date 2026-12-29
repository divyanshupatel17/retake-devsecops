# Findings register

Generated from [`security/findings.json`](../security/findings.json) by `node scripts/findings.mjs`. Owners are roles.
Critical: all customers or product secrets. High: one customer's data or money. Medium: needs another step. Low: helps an attacker.

## Found during the work

Not planted. Tests, scans and reviews found these.

| # | Severity | Asset | Threat | Evidence before | Business impact | Fix | Owner | Retest |
|---|---|---|---|---|---|---|---|---|
| F-14 | High | Container image | Known holes in packages we ship | 25 high findings with a fix, 22 of them from npm inside the base image | More tools for someone who gets in | npm removed from the image, system packages updated, scan blocks the release ([Dockerfile](../app/Dockerfile)) | Platform | 0 critical, 0 high and 0 medium in 148 packages. [scan-before.json](../docs/evidence/scan-before.json), `scan-after.json` |
| F-15 | Medium | API | Some requests get a 502 for no visible reason | 3 broken connections in one load test. Node closed idle connections that the edge still used | A click fails at random, hard to reproduce | The API keeps connections longer than the edge does ([api.ts](../app/src/api.ts)) | Platform | No failed status check in the repeated test (3,320 requests in total). [found-502.txt](../docs/evidence/load/found-502.txt) |
| F-16 | High | Accounts | A taken-over API opens a session for anyone | The API role could create a session for any user id | Row level security would have been worth little | The database compares the password hash itself and only then makes a session ([002_functions.sql](../db/002_functions.sql)) | Backend | Refused, with a test. [access.test.ts](../app/test/integration/access.test.ts) |
| F-17 | Medium | Uploads | The firewall blocks customers | Every real product photo got a 403 | The main feature is broken, and all attack tests are green | Image types allowed for the upload address only. The attack script now also tests normal use ([waf.conf](../edge/waf.conf)) | Platform | Real photo 201, HTML 415. [attack-after.json](../docs/evidence/attack-after.json) |
| F-18 | Medium | Monitoring | A new alert rule is never active | A release changed the rule file, but the running Prometheus kept the old rules | The team believes it is protected and is not | The release restarts monitoring when its files change ([deploy.sh](../scripts/deploy.sh)) | Platform | The new rule was loaded and fired. [alerts-fired.txt](../docs/evidence/alerts-fired.txt) |
| F-19 | Medium | Release | A repair command starts another version | A plain docker compose up used the image tag "dev", not the running release | In an incident, old or untested code goes live | Release and rollback write the running version into .env ([remember.sh](../scripts/remember.sh)) | Platform | Workers killed and started by hand came back with the right version. [worker-killed.txt](../docs/evidence/worker-killed.txt) |

## In the "before" system

F-01 comes from the brief. F-02 to F-13 were added to `baseline/` on purpose, to run the same tests before and after.

| # | Severity | Asset | Threat | Evidence before | Business impact | Fix | Owner | Retest |
|---|---|---|---|---|---|---|---|---|
| F-01 | High | Credits | Customer pays for a failed video | 26 of 50 people waited 60 s, got an error and paid 78 credits | Lost money, refunds by hand, lost trust | Hold first, charge only in the same transaction that marks the video finished ([002_functions.sql](../db/002_functions.sql)) | Backend | 0 credits lost in every load test, and after a real crash with 50 jobs open. [load](../docs/evidence/load), [crash-recovery.txt](../docs/evidence/crash-recovery.txt) |
| F-02 | High | Customer data | Read another customer's job by changing the id | Bob reads Alice's product and email | Launch plans and personal data leak | Row level security, random ids ([003_access.sql](../db/003_access.sql)) | Backend | 404, and an alert after 10 tries. `attack-*.json` |
| F-03 | Critical | Admin functions | Normal account calls the admin API | 200, jobs of all customers | All customer data in one request | Role checked inside the database, every use written to an audit log ([002_functions.sql](../db/002_functions.sql)) | Backend | 404, and an alert after 3 tries. `attack-*.json` |
| F-04 | Critical | Keys and prompts | Read them in the JavaScript of the page | Prompt, model key, internal address and price rules in the bundle | Competitors copy the product, strangers spend our AI budget | Only in the database. A build that contains one is refused ([bundle.ts](../app/src/bundle.ts)) | Frontend | 0 found in the bundle and in all recorded traffic. `agent-view-*.json` |
| F-05 | High | Template library | Copy the whole library with a script | All 1,202 templates with prompts in 0.1 s, no login | The product's own know-how is copied | Pages of 24, limits by address and account, challenge, login after 72, prompt not readable by the API ([limits.ts](../app/src/limits.ts)) | Backend | 72 templates, 0 prompts, also with 40 addresses together. `scrape-*.json` |
| F-06 | High | Video files | Open a customer's video by guessing its address | /media/1.mp4 opens without a login | Unreleased ads are public | No public folder. The API checks the owner for every file ([api.ts](../app/src/api.ts)) | Backend | 401 without login, 404 for Bob. `attack-*.json` |
| F-07 | High | Database | One mistake in the API gives everything | The app connects as superuser | Any SQL mistake exposes or deletes all data | Two roles that own nothing, no direct writes to credits, jobs or roles ([003_access.sql](../db/003_access.sql)) | Backend | The roles are refused 24 forbidden actions in tests. [access.test.ts](../app/test/integration/access.test.ts) |
| F-08 | Medium | Accounts | Guess a password without end | 25 of 25 guesses answered | Weak passwords are found | 10 tries per email and 30 per address in 15 minutes, slow hash, alert ([limits.ts](../app/src/limits.ts)) | Backend | 30 addresses together get 10 tries at one account. [scrape-after.json](../docs/evidence/scrape-after.json) |
| F-09 | Low | Code details | Learn from error messages | Stack trace with file paths | Makes the next attack easier | Short error code and a request id. Details stay in the log ([api.ts](../app/src/api.ts)) | Backend | No internals in any answer. `attack-*.json` |
| F-10 | Medium | Uploads | Upload a web page as a photo | HTML accepted as image/png | Script runs on our address in a customer's browser | Type read from the bytes, 2 MB, never served from a public folder ([image.ts](../app/src/image.ts)) | Backend | 415, and real photos still work. `attack-*.json` |
| F-11 | Medium | Credits | Another website starts jobs in a signed-in browser | Accepted, 3 credits spent | Credits are spent without a click | SameSite cookie, and writes only from our own address ([api.ts](../app/src/api.ts)) | Backend | 403 wrong_origin. `attack-*.json` |
| F-12 | Low | Web page | Frame the page or inject a script | No protective headers | Clicks and sessions can be stolen | Strict content security policy without inline code ([nginx.conf](../edge/nginx.conf)) | Platform | All headers set. The policy also reported the incident. `attack-*.json` |
| F-13 | Medium | Sessions | A script reads the login cookie | Readable by any script | One script mistake is enough to take over accounts | HttpOnly, Secure, SameSite=Strict, only a hash is stored ([api.ts](../app/src/api.ts)) | Backend | No cookie visible to scripts. `agent-view-*.json` |

## Open

| # | Severity | Asset | Threat | Evidence before | Business impact | Fix | Owner | Retest |
|---|---|---|---|---|---|---|---|---|
| R-01 | Medium | Template library | Several accounts copy the titles slowly | Measured: 4 accounts read all 1,202 titles, 0 prompts | Titles and descriptions can be copied. Prompts cannot | Alert when an account reaches 400 templates a day. Next: verify emails, lower the limit after watching real use ([limits.ts](../app/src/limits.ts)) | Product | Open. The alert fired in the test, but only after the copy. [scrape-after.json](../docs/evidence/scrape-after.json) |
| R-02 | Medium | Admin functions | A stolen admin password is enough | No second factor | Customer list and refunds | Audit log and an alert on many refunds exist. Next: second factor for admins ([api.ts](../app/src/api.ts)) | Backend | Open |
| R-03 | Low | Accounts | Find out if an email has an account | Sign-up answers email_in_use | Helps targeted phishing | Limit of 5 sign-ups an hour per address. Next: answer by email instead ([api.ts](../app/src/api.ts)) | Backend | Open |
