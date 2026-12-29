// VITE_API_URL is only for the incident replay. The release gate blocks absolute addresses.
const GENERATE_API: string = import.meta.env.VITE_API_URL ?? '/api';

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string) { super(code); }
}

type Challenge = { body: string; bits: number; mac: string };

export function report(kind: 'api_unreachable' | 'api_error' | 'script'): void {
  void fetch('/api/telemetry', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind }), keepalive: true }).catch(() => {});
}

export async function solve({ body, bits, mac }: Challenge) {
  const text = new TextEncoder();
  for (let from = 0; ; from += 500) {
    const hashes = await Promise.all(Array.from({ length: 500 }, (_, i) => crypto.subtle.digest('SHA-256', text.encode(`${body}:${from + i}`))));
    const hit = hashes.findIndex((hash) => new DataView(hash).getUint32(0) >>> (32 - bits) === 0);
    if (hit >= 0) return { body, mac, counter: from + hit };
  }
}

export async function call<T>(path: string, options: { method?: string; json?: unknown; file?: Blob; key?: string } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.json !== undefined) headers['content-type'] = 'application/json';
  if (options.key) headers['idempotency-key'] = options.key;
  const init: RequestInit = {
    method: options.method ?? (options.json !== undefined || options.file ? 'POST' : 'GET'),
    headers, body: options.file ?? (options.json !== undefined ? JSON.stringify(options.json) : undefined),
  };
  let response: Response;
  try {
    response = await fetch((path === '/generate' ? GENERATE_API : '/api') + path, init);
  } catch {
    report('api_unreachable');
    throw new ApiError(0, 'offline');
  }
  const data = response.status === 204 ? {} : await response.json().catch(() => ({}));
  if (response.status === 429 && data.error === 'challenge_required') {
    await call('/challenge/pass', { json: await solve(data.challenge) });
    return call(path, options);
  }
  if (response.status >= 500) report('api_error');
  if (!response.ok) throw new ApiError(response.status, data.error ?? 'unknown');
  return data as T;
}

const MESSAGES: Record<string, string> = {
  offline: 'We could not reach the studio. You were not charged.',
  wrong_email_or_password: 'That email and password do not match.',
  email_in_use: 'There is already an account with this email.',
  invalid_input: 'Check the email. The password needs 10 characters or more.',
  not_enough_credits: 'You do not have enough credits for this template.',
  too_many_open_jobs: 'You have 5 videos in progress. Wait for one to finish.',
  slow_down: 'Too many requests. Wait a minute and try again.',
  too_large: 'The photo must be smaller than 2 MB.',
  png_jpeg_or_webp_only: 'Use a PNG, JPEG or WebP photo.',
};
export const explain = (error: unknown): string =>
  (error instanceof ApiError && MESSAGES[error.code]) || 'Something went wrong. You were not charged.';
