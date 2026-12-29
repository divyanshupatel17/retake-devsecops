# Load test: 50 users click Generate at once

| | Before | Queue, 10 at a time | Queue, 50 at a time |
|---|---|---|---|
| Users who got a video | 24 of 50 | 50 of 50 | 50 of 50 |
| Credits lost | 78 | 0 | 0 |
| Click to first answer, median / p95 | 60.0 s / 60.0 s | 0.52 s / 0.62 s | **0.20 s / 0.28 s** |
| Click to finished video, median / p95 | 38 s / 59 s (24 users) | 194 s / 335 s | **65 s / 89 s** |
| All finished after | never for 26 users | 360 s | **90 s** |
| Videos per minute | about 24 | about 8 | about 33 |

One video takes 30 to 90 seconds, so 90 seconds for all 50 is close to the best possible.

![Dashboard during the tests](visuals/dashboard-50-slots.png)

Raw results: [`evidence/load/`](evidence/load/).

## Bottlenecks

1. **Edge timeout.** The old design kept one request open per video, and the edge closed it after 60 seconds. Longer videos became
   504s with the credits already gone. A bigger server would not help. Answering at once with a job id does.
2. **Worker slots.** With 10 slots, 50 videos needed 5 rounds and `QueueTooSlow` fired. Workers mostly wait, so I raised
   `WORKER_CONCURRENCY` from 5 to 25 on 2 workers, at about 48 MB each. With a real provider, its rate limit would decide.
3. **Random 502s.** Node closed idle connections after 5 seconds, while the edge reused them for 60. The API now keeps them for 75
   seconds ([log](evidence/load/found-502.txt)).

## What did not help

More database connections. With 150 short jobs (median / p95 of a click):

| Connections per API container | Run 1 | Run 2 |
|---|---|---|
| 10 | 87 / 156 ms | 70 / 138 ms |
| 20 | 75 / 234 ms | 91 / 171 ms |

The gap is smaller than the noise between equal runs, so it stays at 10. All 600 jobs finished with 0 credits lost.

## Crash recovery

During one run my disk filled up and Docker stopped with 50 paid videos open. After the restart 40 finished on the first try and 10 on
the second, without manual work: 50 charges, 0 wallet mismatches ([log](evidence/crash-recovery.txt)). Killing both workers on purpose
gave the same result, one charge ([log](evidence/worker-killed.txt)).

## Setup

| | |
|---|---|
| Machine | Intel i7-13620H, 32 GB RAM, Windows 11, Docker Desktop with 15.4 GB |
| Load | k6 2.4.0, 50 users with their own accounts and addresses, **all limits on** |
| Steps | Sign in, click within the same second, poll every 3 seconds |
| Date | 29 December 2026 |
| Repeat | `load/run.sh before\|after NAME [CLICKS]` |

**Limits of this test:** the load generator shares the machine, there is no real network, and each main column is one run. The numbers
compare designs and do not predict production.
