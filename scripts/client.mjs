// Small HTTP client shared by the test scripts.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

export const BASE = process.env.BASE ?? 'http://localhost:8080';
export const demoPassword = () => readFileSync(new URL('../.secrets/demo_password', import.meta.url), 'utf8').trim();
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class Client {
  constructor(base = BASE, headers = {}) { this.base = base; this.headers = headers; this.cookie = ''; }
  async request(path, { method, json, headers = {}, body } = {}) {
    const response = await fetch(this.base + path, {
      method: method ?? (json !== undefined || body ? 'POST' : 'GET'), redirect: 'manual',
      headers: { origin: this.base, ...(json !== undefined && { 'content-type': 'application/json' }), ...(this.cookie && { cookie: this.cookie }), ...this.headers, ...headers },
      body: body ?? (json !== undefined ? JSON.stringify(json) : undefined),
    });
    const set = response.headers.getSetCookie?.()[0];
    if (set) this.cookie = set.split(';')[0];
    const text = await response.text();
    let data; try { data = JSON.parse(text); } catch { data = text; }
    return { status: response.status, data, text, headers: response.headers };
  }
  async login(email, password = demoPassword()) {
    const result = await this.request('/api/login', { json: { email, password } });
    if (result.status !== 200) throw new Error(`login ${email}: ${result.status} ${result.text}`);
    return this;
  }
  generate(template, product = 'Test product', key = crypto.randomUUID()) {
    return this.request('/api/generate', { json: { template, product }, headers: { 'idempotency-key': key } });
  }
}

export function solve({ body, bits, mac }) {
  for (let counter = 0; ; counter++) {
    if (createHash('sha256').update(`${body}:${counter}`).digest().readUInt32BE(0) >>> (32 - bits) === 0) return { body, mac, counter };
  }
}
