import type { Env } from '../db/config.js';

/** Whether the server runs as the public demonstration with shared accounts (D-36). Off unless `DEMO_MODE=true`. */
export const DEMO_MODE = Symbol('DEMO_MODE');

/** `true` or `false`, nothing else: a typo must stop the start, not publish a demonstration without its restrictions. */
export function demoModeFromEnv(env: Env = process.env): boolean {
  const raw = env.DEMO_MODE || 'false';
  if (raw !== 'true' && raw !== 'false') throw new Error(`DEMO_MODE must be "true" or "false", got "${raw}"`);
  return raw === 'true';
}
