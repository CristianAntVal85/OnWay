import { describe, expect, it } from 'vitest';
import { demoModeFromEnv } from '../../src/demo/config.js';

describe('demoModeFromEnv', () => {
  it('is off without the variable, when empty and with false; on only with true', () => {
    expect(demoModeFromEnv({})).toBe(false);
    expect(demoModeFromEnv({ DEMO_MODE: '' })).toBe(false);
    expect(demoModeFromEnv({ DEMO_MODE: 'false' })).toBe(false);
    expect(demoModeFromEnv({ DEMO_MODE: 'true' })).toBe(true);
  });

  it('refuses anything else instead of guessing: a typo must not publish an unprotected demo', () => {
    for (const value of ['1', 'yes', 'TRUE', 'on']) expect(() => demoModeFromEnv({ DEMO_MODE: value })).toThrow(/DEMO_MODE must be "true" or "false"/);
  });
});
