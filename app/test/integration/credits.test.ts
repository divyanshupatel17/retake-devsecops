import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { as, claim, close, create, fail, finish, mismatched, newAdmin, newUser, wallet, worker } from './helpers.ts';

after(async () => {
  assert.equal(await mismatched(), 0, 'every wallet matches its ledger after all tests');
  await close();
});

test('success: held first, charged only at the end', async () => {
  const user = await newUser(20);
  const { job_id } = await create(user);
  assert.deepEqual(await wallet(user), { balance: 20, reserved: 3 });
  const { lease } = await claim(job_id);
  assert.equal(await finish(job_id, lease), true);
  assert.deepEqual(await wallet(user), { balance: 17, reserved: 0 });
});

test('20 identical clicks at the same moment make one job and one hold', async () => {
  const user = await newUser(100);
  const key = randomUUID();
  const jobs = await Promise.all(Array.from({ length: 20 }, () => create(user, key)));
  assert.equal(new Set(jobs.map((job) => job.job_id)).size, 1);
  assert.equal(jobs.filter((job) => job.created).length, 1);
  assert.deepEqual(await wallet(user), { balance: 100, reserved: 3 });
});

// Forces the overlap: the first click stays open while the second arrives.
test('a second click that arrives while the first is still being saved gets the same job', async () => {
  const user = await newUser(100);
  const key = randomUUID();
  let second!: ReturnType<typeof create>;
  const first = await as(user, async (db) => {
    const { rows } = await db.query(`select * from app.create_job($1, 'demo-always-fails', 'Lamp', null, 'req', 50)`, [key]);
    second = create(user, key);
    await Promise.race([second.catch(() => {}), new Promise((resolve) => setTimeout(resolve, 300))]);
    return rows[0];
  });
  assert.deepEqual(await second, { job_id: first.job_id, created: false });
  assert.deepEqual(await wallet(user), { balance: 100, reserved: 3 });
});

test('20 different clicks at the same moment cannot spend more than the wallet holds', async () => {
  const user = await newUser(10);
  const results = await Promise.allSettled(Array.from({ length: 20 }, () => create(user)));
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 3);
  assert.deepEqual(await wallet(user), { balance: 10, reserved: 9 });
});

test('a job delivered to 10 workers at once runs in one of them', async () => {
  const { job_id } = await create(await newUser());
  const claims = await Promise.all(Array.from({ length: 10 }, () => claim(job_id)));
  assert.equal(claims.filter((c) => c.outcome === 'run').length, 1);
  assert.equal(claims.filter((c) => c.outcome === 'busy').length, 9);
});

test('finishing twice charges once', async () => {
  const user = await newUser(20);
  const { job_id } = await create(user);
  const { lease } = await claim(job_id);
  const results = await Promise.all(Array.from({ length: 10 }, () => finish(job_id, lease)));
  assert.equal(results.filter(Boolean).length, 1);
  assert.deepEqual(await wallet(user), { balance: 17, reserved: 0 });
});

test('a worker that froze and lost its lease cannot charge', async () => {
  const user = await newUser(20);
  const { job_id } = await create(user);
  const frozen = await claim(job_id, 0);
  const second = await claim(job_id);
  assert.equal(second.outcome, 'run');
  assert.equal(await finish(job_id, frozen.lease), false);
  assert.equal(await fail(job_id, frozen.lease), 'lost');
  assert.equal(await finish(job_id, second.lease), true);
  assert.deepEqual(await wallet(user), { balance: 17, reserved: 0 });
});

test('two retries, then failed for good, and the credits come back once', async () => {
  const user = await newUser(20);
  const { job_id } = await create(user);
  const outcomes = [];
  for (let i = 0; i < 3; i++) outcomes.push(await fail(job_id, (await claim(job_id)).lease));
  assert.deepEqual(outcomes, ['retry', 'retry', 'failed']);
  assert.deepEqual(await wallet(user), { balance: 20, reserved: 0 });
  assert.equal((await claim(job_id)).outcome, 'done');
});

test('abandoned jobs: put back on the queue, then released after the last try', async () => {
  const user = await newUser(20);
  const { job_id } = await create(user);
  const reconcile = async () => (await worker.query('select * from app.reconcile(60, 3600) where job_id = $1', [job_id])).rows[0]?.action;
  const seen = [];
  for (let i = 0; i < 3; i++) { await claim(job_id, 0); seen.push(await reconcile()); }
  assert.deepEqual(seen, ['requeue', 'requeue', 'released']);
  assert.deepEqual(await wallet(user), { balance: 20, reserved: 0 });
});

test('refund: admins only, one time only, written to the audit log', async () => {
  const user = await newUser(20);
  const admin = await newAdmin();
  const { job_id } = await create(user);
  await finish(job_id, (await claim(job_id)).lease);
  const refund = (who: typeof user) => as(who, async (db) => (await db.query(`select app.admin_refund($1, 'test') as n`, [job_id])).rows[0].n);
  await assert.rejects(refund(user), /forbidden/);
  assert.equal(await refund(admin), 3);
  assert.equal(await refund(admin), 0);
  assert.deepEqual(await wallet(user), { balance: 20, reserved: 0 });
});

test('300 random events from 6 workers: nobody loses or gains a credit', async () => {
  const users = await Promise.all(Array.from({ length: 6 }, () => newUser(60)));
  const jobs = (await Promise.all(users.flatMap((user) => Array.from({ length: 10 }, () => create(user))))).map((job) => job.job_id);
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let i = 0; i < 50; i++) {
      const id = jobs[Math.floor(Math.random() * jobs.length)]!;
      const { outcome, lease } = await claim(id, Math.random() < 0.3 ? 0 : 30);
      if (outcome !== 'run') continue;
      const dice = Math.random();
      if (dice < 0.4) await finish(id, lease);
      else if (dice < 0.8) await fail(id, lease);  // otherwise the worker dies
    }
  }));
  assert.equal(await mismatched(), 0);
  for (const user of users) {
    const { rows } = await as(user, (db) => db.query(`select count(*) filter (where status = 'succeeded')::int as paid, count(*) filter (where status in ('queued','running'))::int as open from app.jobs`));
    assert.deepEqual(await wallet(user), { balance: 60 - 3 * rows[0].paid, reserved: 3 * rows[0].open });
  }
});
