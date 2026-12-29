import { readFileSync } from 'node:fs';

// Secrets come from files, so they never show up in docker inspect.
export function secret(name: string): string {
  return readFileSync(`${process.env.SECRETS_DIR ?? '/run/secrets'}/${name}`, 'utf8').trim();
}

export function num(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) throw new Error(`${name} must be a positive number, got "${raw}"`);
  return value;
}

export const env = {
  release: process.env.RELEASE ?? 'dev',
  publicOrigin: process.env.PUBLIC_ORIGIN ?? 'http://localhost:8080',
  redisHost: process.env.REDIS_HOST ?? 'redis',
  pgHost: process.env.PG_HOST ?? 'postgres',
  mediaDir: process.env.MEDIA_DIR ?? '/media',
};

export const QUEUE = 'generate';
export const LEASE_SECONDS = 30;
