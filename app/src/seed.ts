// Fictional demo data.
import type pg from 'pg';
import { hashPassword } from './auth.ts';

const CATEGORIES = ['Kitchen', 'Skincare', 'Footwear', 'Toys', 'Stationery', 'Coffee', 'Furniture', 'Bags', 'Audio', 'Garden', 'Pets', 'Fitness'];
const SHOTS = ['Slow push in', 'Turntable', 'Top-down', 'Hand reveal', 'Unboxing', 'Macro detail', 'Side dolly', 'Before and after', 'Three quick cuts', 'Shelf pan'];
const LIGHT = ['morning window', 'soft studio', 'hard noon sun', 'golden hour', 'candle light', 'overcast', 'shop display', 'night street', 'white cyclorama', 'rain on glass'];

export async function seed(db: pg.Client, password: string): Promise<void> {
  const { rows } = await db.query('select 1 from app.templates limit 1');
  if (rows.length) return;

  const templates = CATEGORIES.flatMap((category, c) => SHOTS.flatMap((shot, s) => LIGHT.map((light, l) => ({
    slug: `${category}-${shot}-${light}`.toLowerCase().replaceAll(' ', '-'),
    title: `${shot}, ${light}`,
    description: `${shot} on one product in ${light}. 15 seconds, vertical.`,
    category, cost: 2 + ((c + s + l) % 4), canary: false, fault: null as string | null,
    prompt: `PROMPT-CONFIDENTIAL (fictional) ${shot} / ${light} / ${category}: camera path ${s}, light rig ${l}, grade ${c}.`,
  }))));
  // Mixes the order. 137 and 1200 share no factor, so each template appears once.
  const mixed = templates.map((_, i) => templates[(i * 137) % templates.length]!);
  const demo = (slug: string, title: string, description: string, fault: string) =>
    ({ slug, title, description, category: 'Demo', cost: 3, canary: false, fault, prompt: 'PROMPT-CONFIDENTIAL (fictional) demo' });
  mixed.splice(2, 0,
    demo('demo-fails-once', 'Fails once, then works', 'Shows a safe retry. You are charged one time.', 'once'),
    demo('demo-always-fails', 'Always fails', 'Shows a failed job. Your credits come back.', 'always'));
  // Marker row. If this text shows up anywhere, the database leaked.
  mixed.push({ slug: 'canary-7f3a', title: 'Halvorsen teapot, violet haze', description: 'Fictional marker row.', category: 'Canary', cost: 2, canary: true, fault: null, prompt: 'PROMPT-CONFIDENTIAL (fictional) canary' });

  await db.query(`insert into app.templates (slug, position, title, description, category, cost, prompt, is_canary, demo_fault)
    select t->>'slug', n, t->>'title', t->>'description', t->>'category', (t->>'cost')::int, t->>'prompt', (t->>'canary')::boolean, t->>'fault'
    from jsonb_array_elements($1::jsonb) with ordinality as x(t, n)`, [JSON.stringify(mixed)]);

  const hash = await hashPassword(password);  // one hash for all, scrypt is slow
  const people = [['admin@example.test', 'admin', 20], ['alice@example.test', 'user', 20], ['bob@example.test', 'user', 20],
    ...Array.from({ length: 50 }, (_, i) => [`load${i + 1}@example.test`, 'user', 100])] as const;
  for (const [email, role, credits] of people) {
    await db.query(`with u as (insert into app.users (email, password_hash, role) values ($1, $2, $3) returning id),
      w as (insert into app.wallets (user_id, balance) select id, $4 from u)
      insert into app.credit_ledger (user_id, kind, amount, note) select id, 'grant', $4, 'Demo credits' from u`, [email, hash, role, credits]);
  }
}
