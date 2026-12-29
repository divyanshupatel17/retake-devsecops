import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { checkChallenge, hashPassword, leadingZeroBits, newChallenge } from '../../src/auth.ts';
import { problems } from '../../src/bundle.ts';
import { imageType } from '../../src/image.ts';

function answer(challenge: { body: string; bits: number; mac: string }) {
  for (let counter = 0; ; counter++) {
    if (leadingZeroBits(createHash('sha256').update(`${challenge.body}:${counter}`).digest()) >= challenge.bits) return { ...challenge, counter };
  }
}

test('challenge: right answer passes, everything else fails', () => {
  const solved = answer(newChallenge('key', 8, '1.1.1.1'));
  assert.ok(checkChallenge('key', solved, '1.1.1.1'));
  assert.equal(checkChallenge('key', solved, '2.2.2.2'), null, 'other address');
  assert.equal(checkChallenge('other', solved, '1.1.1.1'), null, 'other key');
  assert.equal(checkChallenge('key', solved, '1.1.1.1', Date.now() + 6 * 60_000), null, 'too late');
  assert.equal(checkChallenge('key', { ...solved, body: solved.body.replace('.8.', '.0.') }, '1.1.1.1'), null, 'easier challenge made by the client');
});

test('password: same salt gives the same hash, a new account gets a new salt', async () => {
  const stored = await hashPassword('correct horse battery');
  const salt = stored.split('$')[1];
  assert.equal(await hashPassword('correct horse battery', salt), stored);
  assert.notEqual(await hashPassword('wrong', salt), stored);
  assert.notEqual(await hashPassword('correct horse battery'), stored);
});

test('release gate: blocks what must not reach a browser', () => {
  assert.deepEqual(problems('fetch("/api/generate")'), []);
  assert.match(problems('const a="http://localhost:8000/api"')[0]!, /localhost/);
  assert.match(problems('fetch("https://render.internal/x")')[0]!, /render\.internal/);
  assert.ok(problems('x="PROMPT-CONFIDENTIAL camera"').includes('template prompt'));
  assert.ok(problems(`k="sk-${'a'.repeat(24)}"`).includes('provider key'));
});

test('upload: the type comes from the bytes', () => {
  assert.equal(imageType(Buffer.from('\x89PNG\r\n\x1a\n....', 'latin1')), 'image/png');
  assert.equal(imageType(Buffer.from('<svg onload=alert(1)>')), null);
  assert.equal(imageType(Buffer.from('<html>')), null);
  assert.equal(imageType(Buffer.alloc(0)), null);
});
