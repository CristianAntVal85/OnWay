import { DEFAULT_PUBLIC_LIMITS, type PublicLimits } from '../common/public-rate-limiter.js';
import { readSecret, type Env } from '../db/config.js';

export const IDENTITY_OPTIONS = Symbol('IDENTITY_OPTIONS');

export interface IdentityOptions {
  /** HMAC key of the CSRF tokens (D-H0-08). Read from a file, never from the repository (rule 10). */
  csrfSecret: Buffer;
  /** Lifetime of a session (D-H0-07). */
  sessionTtlMs: number;
  /** Per-IP limits of the public operations (`login`, `register`, `forgotPassword` and `resetPassword`). Unset keys use `DEFAULT_PUBLIC_LIMITS`; tests pass small ones. */
  publicLimits?: Partial<PublicLimits>;
}

const MIN_SECRET_BYTES = 32;
const DEFAULT_TTL_HOURS = 12;

export function identityOptionsFromEnv(env: Env = process.env): IdentityOptions {
  const secret = Buffer.from(readSecret(env, 'CSRF_SECRET'), 'utf8');
  if (secret.length < MIN_SECRET_BYTES) throw new Error(`the CSRF secret must have at least ${MIN_SECRET_BYTES} bytes`);
  const hours = Number(env.SESSION_TTL_HOURS ?? DEFAULT_TTL_HOURS);
  if (!Number.isFinite(hours) || hours <= 0 || hours > 24 * 30) throw new Error('SESSION_TTL_HOURS must be between 0 and 720');
  return { csrfSecret: secret, sessionTtlMs: Math.round(hours * 3_600_000), ...loginLimit(env) };
}

/** `LOGIN_MAX_ATTEMPTS`: logins per IP and window. The local and test stacks raise it, because everything there comes from one address. */
function loginLimit(env: Env): Pick<IdentityOptions, 'publicLimits'> {
  if (!env.LOGIN_MAX_ATTEMPTS) return {};
  const max = Number(env.LOGIN_MAX_ATTEMPTS);
  if (!Number.isInteger(max) || max < 1) throw new Error(`LOGIN_MAX_ATTEMPTS must be a positive integer, got "${env.LOGIN_MAX_ATTEMPTS}"`);
  return { publicLimits: { login: { ...DEFAULT_PUBLIC_LIMITS.login, max } } };
}
