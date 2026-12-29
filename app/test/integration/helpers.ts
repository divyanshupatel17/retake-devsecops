import { randomBytes, randomUUID } from 'node:crypto';
import pg from 'pg';
import { hashToken } from '../../src/auth.ts';
import { secret } from '../../src/config.ts';
import { asSession, connect, type Db } from '../../src/db.ts';

export const api = connect('app_api');
export const worker = connect('app_worker');

const setup = new pg.Pool({ host: 'postgres', database: 'studio', user: 'postgres', password: secret('postgres_password'), max: 5 });
export const close = () => Promise.all([api.end(), worker.end(), setup.end()]);

export type User = { id: string; email: string; session: string };
const newSession = () => hashToken(randomBytes(16).toString('hex'));

export async function newUser(credits = 20): Promise<User> {
  const email = `${randomUUID()}@example.test`, session = newSession();
  await api.query(`select app.signup($1, 'scrypt$salt$key', decode($2, 'hex'))`, [email, session]);
  const { rows: [{ id }] } = await setup.query('select id from app.users where email = $1', [email]);
  if (credits !== 20) {
    await setup.query('update app.wallets set balance = $2 where user_id = $1', [id, credits]);
    await setup.query('update app.credit_ledger set amount = $2 where user_id = $1', [id, credits]);
  }
  return { id, email, session };
}
export async function newAdmin(): Promise<User> {
  const user = await newUser();
  await setup.query(`update app.users set role = 'admin' where id = $1`, [user.id]);
  return user;
}
export const as = <T>(user: User, work: (db: Db) => Promise<T>) => asSession(api, user.session, work);

export const create = (user: User, key: string = randomUUID(), maxOpen = 50, template = 'demo-always-fails') =>
  as(user, async (db) => (await db.query('select * from app.create_job($1, $2, $3, null, $4, $5)', [key, template, 'Lamp', 'req', maxOpen])).rows[0] as { job_id: string; created: boolean });
export const wallet = (user: User) => as(user, async (db) => (await db.query('select balance, reserved from app.wallets')).rows[0] as { balance: number; reserved: number });
export const claim = async (id: string, lease = 30) => (await worker.query('select * from app.claim_job($1, $2)', [id, lease])).rows[0] as { outcome: string; lease: string; attempt: number };
export const finish = async (id: string, lease: string) => (await worker.query('select app.finish_job($1, $2) as ok', [id, lease])).rows[0].ok as boolean;
export const fail = async (id: string, lease: string) => (await worker.query(`select app.fail_attempt($1, $2, 'test') as outcome`, [id, lease])).rows[0].outcome as string;
export const mismatched = async () => Number((await worker.query('select mismatched_wallets as n from app.ops_stats()')).rows[0].n);
