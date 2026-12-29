import pg from 'pg';
import { env, num, secret } from './config.ts';
import { errorText, log } from './log.ts';

export function connect(role: 'app_api' | 'app_worker'): pg.Pool {
  const pool = new pg.Pool({
    host: env.pgHost,
    database: 'studio',
    user: role,
    password: secret(`${role}_password`),
    max: num('PG_POOL', 10),
    connectionTimeoutMillis: 5_000,
    statement_timeout: 5_000,
    idle_in_transaction_session_timeout: 10_000,
    application_name: role,
  });
  pool.on('error', (error) => log('error', 'db_connection_lost', { error: errorText(error) }));
  return pool;
}

export type Db = pg.PoolClient;

// The session setting ends with the transaction, so pooled connections never leak an identity.
export async function asSession<T>(pool: pg.Pool, sessionHash: string, work: (db: Db) => Promise<T>): Promise<T> {
  const db = await pool.connect();
  try {
    await db.query('begin');
    await db.query(`select set_config('app.session', $1, true)`, [sessionHash]);
    const result = await work(db);
    await db.query('commit');
    return result;
  } catch (error) {
    await db.query('rollback').catch(() => {});
    throw error;
  } finally {
    db.release();
  }
}
