// Runs once per release. The only code with superuser access.
import { readdir, readFile } from 'node:fs/promises';
import pg from 'pg';
import { env, secret } from './config.ts';
import { log } from './log.ts';
import { seed } from './seed.ts';

const db = new pg.Client({ host: env.pgHost, database: 'studio', user: 'postgres', password: secret('postgres_password') });
await db.connect();
await db.query('select pg_advisory_lock(727000)');

// Owns the schema and cannot log in, so security definer functions get no extra rights.
await db.query(`do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'studio_owner') then create role studio_owner nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'app_api') then create role app_api login; end if;
  if not exists (select 1 from pg_roles where rolname = 'app_worker') then create role app_worker login; end if;
end $$`);
for (const role of ['app_api', 'app_worker']) {  // also rotates the password
  await db.query(`alter role ${role} with nosuperuser nobypassrls nocreatedb nocreaterole password ${pg.escapeLiteral(secret(`${role}_password`))}`);
}
await db.query('grant create on database studio to studio_owner');
await db.query('create table if not exists public.migrations (name text primary key, at timestamptz not null default now())');

const done = new Set((await db.query<{ name: string }>('select name from public.migrations')).rows.map((row) => row.name));
for (const name of (await readdir('/db')).filter((file) => file.endsWith('.sql')).sort()) {
  if (done.has(name)) continue;
  await db.query('begin');
  await db.query('set local role studio_owner');
  await db.query(await readFile(`/db/${name}`, 'utf8'));
  await db.query('reset role');
  await db.query('insert into public.migrations (name) values ($1)', [name]);
  await db.query('commit');
  log('info', 'migrated', { name });
}

if (process.env.DEMO_DATA === 'true') await seed(db, secret('demo_password'));
await db.end();
log('info', 'database_ready');
