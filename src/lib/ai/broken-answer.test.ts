import { describe, expect, it, vi } from 'vitest';
import { safeParseJSON } from './generate-core';

describe('an answer that is almost right', () => {
  it('is mended when a mark is out of place', () => {
    expect(safeParseJSON('{"title": "Ada\'s list", "steps": ["Type it" "Run it"], "minutes": 60}')).toEqual({ title: "Ada's list", steps: ['Type it', 'Run it'], minutes: 60 });
  });
  it('is not used when it was cut off', () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => safeParseJSON('{"title": "Ada", "parts": [{"a": 1}, {"b": "half a sen')).toThrow();
    quiet.mockRestore();
  });
});
