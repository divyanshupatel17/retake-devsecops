# Postmortem: Generate Video down for 3 h 50 min

Fictional incident from the brief, times in IST. Blameless: it looks for causes in the system, not in people.
*Inferred* marks my own conclusions where the brief gives no detail.

## Summary

On Friday at 10:05 a new frontend was deployed by hand. Its Generate button called `http://localhost:8000/api`, the customer's own
computer. From 10:20 every click failed and still cost credits. The first complaint came by WhatsApp at 12:40, the cause was found
at 13:30, and the old version was back at 14:10. 312 generations failed, and their credits are not refunded yet.

## Impact

| | |
|---|---|
| Outage | 10:20 to 14:10, 3 h 50 min |
| Failed generations | 312, about 81 an hour |
| Credits | Deducted for all 312. The number of customers is not known yet |
| Not affected | Sign-ups, so new customers met a broken product |

| Phase | Time | Length |
|---|---|---|
| Undetected | 10:20 to 12:40 | **2 h 20 min** |
| Diagnosis | 12:40 to 13:30 | 50 min |
| Restore | 13:30 to 14:10 | 40 min |

61% of the outage passed before anyone knew, so faster detection matters more than a faster fix.

## Timeline

| Time | Event |
|---|---|
| 10:05 | New frontend deployed by hand |
| 10:20 | First known failure. Sign-ups continue, credits are still deducted |
| 12:40 | First complaint, by WhatsApp |
| 13:30 | A developer finds the page calling `http://localhost:8000/api` |
| 14:10 | Old version restored by hand |

*Inferred:* between 10:05 and 10:20 browsers still used the cached old page. Server logs can confirm it.

## Root cause

The API address was a build setting, and the release was built with a developer's local value. *Inferred:* it worked for the
developer, because an API does run on port 8000 there.

Three gaps turned a mistake into an incident:

1. **No check between build and customer.** The release was a single manual step.
2. **An address that did not need to be a setting.** On a shared origin the page can call `/api`.
3. **Credits taken apart from the work.** The server never saw the 312 requests, yet the credits were gone. *Inferred:* the page
   triggers the deduction in a separate call. That lets the browser decide who pays, which is also a security flaw. **Confirm first.**

## Why nobody noticed

No request reached the server, so there were no errors, slow responses or 5xx. **An alert on server errors would have stayed
quiet.** The visible sign was outside: people signed in and nobody created a video. Nothing measured that.

## Credit reconciliation

When in doubt, refund. A few credits cost less than a wrong refusal.

1. **Freeze:** export deductions and videos from 10:05 to midnight. Some people kept the broken page open after 14:10.
2. **Match:** find deductions without a finished video, by job id or by account and time. Expect about 312. If not, stop and find out why.
3. **Review:** a second person checks 10 random rows and the 5 largest accounts.
4. **Refund once:** each refund carries the id of its deduction, and a unique index blocks a second one.
5. **Verify:** the query from step 2 returns nothing, and every wallet matches its ledger.
6. **Tell customers** the same day what broke and how many credits came back.

In this repository steps 2 and 5 are one query, which should return no rows:

```sql
select l.user_id, l.job_id, l.amount from app.credit_ledger l join app.jobs j on j.id = l.job_id
where l.kind = 'charge' and j.status <> 'succeeded'
  and not exists (select 1 from app.credit_ledger r where r.job_id = l.job_id and r.kind = 'refund');
```

## What would have helped

I replayed the incident twice with `scripts/incident.sh` ([run 1](evidence/incident.json), [run 2](evidence/incident-second-run.json)).
The release gate was switched off for the replay.

| Control | Effect | Measured, two runs |
|---|---|---|
| Release gate on the built page | **Prevents it** | Build refused: absolute address `http://localhost:8000` |
| Smoke test with the address inside the page | Ends it within a minute | Runs on every release and rolls back |
| `BrowsersCannotReachApi` | Detects it | 27 s, 37 s |
| `ReleasedPageBroken` | Detects it, even without visitors | 47 s, 37 s |
| `NobodyIsGenerating` | Detects it, whatever the cause | 4 min 16 s, 4 min 22 s |
| `scripts/rollback.sh` | Replaces 40 minutes of work | 7 s, 10 s |
| Credits held until success | **No refunds needed** | 0 credits lost |

The replay clicks every 16 to 20 seconds. With fewer visitors the first and third alert take longer.

## Actions

P0: today. P1: this week. P2: this month.

| # | Action | Owner | Priority | In this repository |
|---|---|---|---|---|
| 1 | Refund the 312 generations and write to the customers | Backend, Support | P0 | One refund per job enforced |
| 2 | Charge on the server, only when the video exists | Backend | P0 | Done |
| 3 | Refuse builds with an absolute address, key or prompt | Frontend | P0 | Done |
| 4 | Call `/api` on the same origin and remove the setting | Frontend | P1 | Done, setting kept for the replay |
| 5 | Scripted releases with smoke test and automatic rollback | Platform | P1 | Done |
| 6 | Alerts on the released page, browser reports and missing videos | Platform | P1 | Done |
| 7 | One-command rollback, practised monthly | Platform | P1 | Done |
| 8 | A support channel that reaches the person on call | Support | P2 | Out of scope |
| 9 | No manual Friday releases until 3 and 5 are proven | Everyone | P2 | Out of scope |

**What went well:** the old version was still available, and the developer checked what the page really calls.
**Where we were lucky:** a customer took the time to write.
