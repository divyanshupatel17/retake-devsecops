import { env } from './config.ts';

type Fields = Record<string, unknown>;
const service = process.env.SERVICE ?? 'app';

export function log(level: 'info' | 'warn' | 'error', event: string, fields: Fields = {}): void {
  process.stdout.write(`${JSON.stringify({ time: new Date().toISOString(), level, service, release: env.release, event, ...fields })}\n`);
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
