import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

const sha256 = (value: string) => createHash('sha256').update(value);
export const hashToken = (token: string): string => sha256(token).digest('hex');
export const newToken = (): string => randomBytes(32).toString('base64url');

// OWASP scrypt setting: N=2^15, r=8, p=3.
const COST = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const derive = (password: string, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) => scrypt(password, salt, 32, COST, (error, key) => (error ? reject(error) : resolve(key))));

export async function hashPassword(password: string, salt = randomBytes(16).toString('base64')): Promise<string> {
  return `scrypt$${salt}$${(await derive(password, Buffer.from(salt, 'base64'))).toString('base64')}`;
}

// Proof of work: find a number whose hash starts with `bits` zero bits.
export type Challenge = { body: string; bits: number; mac: string };

const sign = (key: string, body: string) => createHmac('sha256', key).update(body).digest('base64url');

export function newChallenge(key: string, bits: number, ip: string, now = Date.now()): Challenge {
  const body = [randomBytes(12).toString('base64url'), bits, now + 5 * 60_000, hashToken(ip).slice(0, 16)].join('.');
  return { body, bits, mac: sign(key, body) };
}

export function leadingZeroBits(hash: Buffer): number {
  let bits = 0;
  for (const byte of hash) {
    if (byte === 0) { bits += 8; continue; }
    return bits + Math.clz32(byte) - 24;
  }
  return bits;
}

// Returns the challenge id if solved. The caller marks it as used.
export function checkChallenge(key: string, answer: { body: string; mac: string; counter: number }, ip: string, now = Date.now()): string | null {
  const expected = Buffer.from(sign(key, answer.body));
  const given = Buffer.from(answer.mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  const [id, bits, expires, owner] = answer.body.split('.');
  if (!id || Number(expires) < now || owner !== hashToken(ip).slice(0, 16)) return null;
  return leadingZeroBits(sha256(`${answer.body}:${answer.counter}`).digest()) >= Number(bits) ? id : null;
}
