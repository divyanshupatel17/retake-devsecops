import type { Redis } from 'ioredis';

// Fixed window in Redis, shared by all API containers.
export async function count(redis: Redis, key: string, seconds: number, by = 1): Promise<number> {
  const slot = `limit:${key}:${Math.floor(Date.now() / 1000 / seconds)}`;
  const results = await redis.multi().incrby(slot, by).expire(slot, seconds + 5).exec();
  return Number(results?.[0]?.[1] ?? 0);
}

export const LIMITS = {
  signupPerIpHour: 5,
  loginPerIp15m: 30,
  loginPerEmail15m: 10,
  generatePerUserMinute: 10,
  openJobsPerUser: 5,
  uploadsPerUserHour: 30,
  telemetryPerIpMinute: 30,
  browsePerIpMinute: 40,  // then a challenge
  browsePerIpMinutePassed: 120,  // then 429
  templatesWithoutLogin: 72,  // 3 pages
  templatesPerUserDay: 400,  // a third of the library
};
