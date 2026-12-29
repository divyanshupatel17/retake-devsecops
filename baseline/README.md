# Baseline: the "before" system

**Weak on purpose. Never expose it to the internet.** It models the system in the brief: one request that waits for the video,
credits taken first, no queue and no monitoring. Common security mistakes were added so the same tests can run before and after.

It has its own app and database, and the real system imports nothing from it.
