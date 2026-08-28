import { describe, expect, it, vi } from 'vitest';
import { generateTemporaryPassword } from './generate-temporary-password';

describe('generateTemporaryPassword', () => {
  it('returns a 12-character string drawn from the expected alphabet', () => {
    const password = generateTemporaryPassword();

    expect(password).toHaveLength(12);
    expect(password).toMatch(/^[A-HJ-NP-Za-km-z2-9!@#$%]{12}$/);
  });

  it('produces different values across calls', () => {
    const passwords = new Set(Array.from({ length: 20 }, () => generateTemporaryPassword()));

    expect(passwords.size).toBeGreaterThan(1);
  });

  it('uses a cryptographically secure random source rather than Math.random', () => {
    const spy = vi.spyOn(crypto, 'getRandomValues');

    generateTemporaryPassword();

    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });
});
