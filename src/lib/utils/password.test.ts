import { describe, expect, it } from 'vitest';
import {
  generateTempPassword,
  normalizeRillcodTempPassword,
  rillcodPasswordAuthCandidates,
} from './password';

describe('temporary account passwords', () => {
  it('uses the canonical Rillcod@XXXX 4-digit format and upgrades Rillcod# / lowercase variants', () => {
    expect(generateTempPassword()).toMatch(/^Rillcod@\d{4}$/);
    expect(normalizeRillcodTempPassword('rillcod@4821')).toBe('Rillcod@4821');
    expect(normalizeRillcodTempPassword('Rillcod#4821')).toBe('Rillcod@4821');
    expect(normalizeRillcodTempPassword('rillcod#9034')).toBe('Rillcod@9034');
    expect(normalizeRillcodTempPassword('CustomPass!99')).toBe('CustomPass!99');
  });

  it('builds auth fallback candidates bridging @ and # variants seamlessly', () => {
    expect(rillcodPasswordAuthCandidates('Rillcod@4821')).toEqual([
      'rillcod@4821',
      'Rillcod#4821',
      'rillcod#4821',
    ]);
    expect(rillcodPasswordAuthCandidates('Rillcod#4821')[0]).toBe('Rillcod@4821');
    expect(rillcodPasswordAuthCandidates('MyOwnPassword123')).toEqual([]);
  });

  it('produces varied passwords across a registration batch', () => {
    const passwords = Array.from({ length: 30 }, generateTempPassword);
    expect(new Set(passwords).size).toBeGreaterThan(25);
  });
});
