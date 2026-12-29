// Assumes the attacker can run any SQL as the API or worker role.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { api, as, claim, close, create, newUser, worker, type User } from './helpers.ts';

let alice: User, bob: User, job: string;
before(async () => {
  [alice, bob] = await Promise.all([newUser(), newUser()]);
  job = (await create(alice)).job_id;
  await as(alice, (db) => db.query(`insert into app.uploads (user_id, mime, bytes) values ($1, 'image/png', 10)`, [alice.id]));
});
after(close);

const denied = (sql: string, user: User = bob) => assert.rejects(as(user, (db) => db.query(sql)), /permission denied|row-level security/, sql);

for (const table of ['jobs', 'wallets', 'credit_ledger', 'uploads']) {
  test(`${table}: Alice sees her rows, Bob sees none of them, nobody signed in sees nothing`, async () => {
    const rows = async (user: User) => (await as(user, (db) => db.query(`select user_id from app.${table}`))).rows.map((row) => row.user_id);
    assert.ok((await rows(alice)).every((id) => id === alice.id) && (await rows(alice)).length > 0);
    assert.ok(!(await rows(bob)).includes(alice.id));
    assert.equal((await api.query(`select 1 from app.${table}`)).rowCount, 0);
  });
}

test('Bob cannot reach Alice\'s job by id', async () => {
  assert.equal((await as(bob, (db) => db.query('select 1 from app.jobs where id = $1', [job]))).rowCount, 0);
});

test('a made-up session is nobody', async () => {
  const forged = { ...alice, session: 'ab'.repeat(32) };
  assert.equal((await as(forged, (db) => db.query('select 1 from app.jobs'))).rowCount, 0);
  await assert.rejects(create(forged), /unauthenticated/);
});

test('a taken-over API cannot open a session for Alice without her password', async () => {
  const { rows } = await api.query(`select app.login($1, 'scrypt$salt$guess', '\\x01') as ok`, [alice.email]);
  assert.equal(rows[0].ok, false);
  await denied(`insert into app.sessions (token_hash, user_id, expires_at) values ('\\x02', '${alice.id}', now() + interval '1 hour')`);
  const { rows: [{ salt }] } = await api.query('select app.salt_for($1) as salt', [alice.email]);
  assert.equal(salt, 'salt');
});

test('identity does not stay on a pooled connection', async () => {
  await as(alice, (db) => db.query('select 1'));
  const results = await Promise.all(Array.from({ length: 30 }, () => api.query('select app.uid() as id')));
  assert.ok(results.every((r) => r.rows[0].id === null));
});

test('API role: cannot read prompts, password hashes, sessions or the audit log', async () => {
  await denied('select prompt from app.templates');
  await denied('select * from app.templates');
  await denied('select * from app.users');
  await denied('select * from app.sessions');
  await denied('select * from app.audit_log');
});

test('API role: cannot write credits, jobs or roles, or act as the worker', async () => {
  await denied('update app.wallets set balance = 9999');
  await denied(`insert into app.credit_ledger (user_id, kind, amount) values ('${bob.id}', 'grant', 9999)`);
  await denied(`update app.jobs set status = 'succeeded'`);
  await denied('delete from app.jobs');
  await denied(`update app.users set role = 'admin'`);
  await denied(`select app.claim_job('${job}', 30)`);
  await denied(`select app.release_job('${job}', 'x')`);
  await denied(`insert into app.uploads (user_id, mime, bytes) values ('${alice.id}', 'image/png', 1)`);
  await denied('set role studio_owner');
  await denied('create table app.mine (id int)');
});

test('worker role: functions only, no table, no admin', async () => {
  for (const table of ['users', 'sessions', 'jobs', 'wallets', 'credit_ledger', 'templates']) {
    await assert.rejects(worker.query(`select * from app.${table}`), /permission denied/);
  }
  await assert.rejects(worker.query(`select app.admin_refund($1, 'x')`, [job]), /permission denied/);
  await assert.rejects(worker.query(`select app.signup('x@example.test', 'x', '\\x00')`), /permission denied/);
  assert.equal((await claim(randomUUID())).outcome, 'done');
});

// Guards against future tables or functions without access rules.
test('every table has row level security', async () => {
  const { rows } = await api.query(`select relname from pg_class where relnamespace = 'app'::regnamespace and relkind = 'r' and not relrowsecurity`);
  assert.deepEqual(rows, []);
});

test('every function is closed to public, has a fixed search_path, and its owner is not a superuser', async () => {
  const { rows } = await api.query(`select p.proname, r.rolsuper, p.proconfig, has_function_privilege('public', p.oid, 'execute') as public
    from pg_proc p join pg_roles r on r.oid = p.proowner where p.pronamespace = 'app'::regnamespace`);
  assert.ok(rows.length > 15);
  assert.deepEqual(rows.filter((f) => f.rolsuper || f.public || !f.proconfig?.some((c: string) => c.startsWith('search_path='))), []);
  const roles = await api.query(`select rolname from pg_roles where rolname in ('app_api', 'app_worker', 'studio_owner') and (rolsuper or rolbypassrls or rolcreaterole)`);
  assert.deepEqual(roles.rows, []);
});
