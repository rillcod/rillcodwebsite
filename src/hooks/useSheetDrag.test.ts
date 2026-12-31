import { describe, expect, it } from 'vitest';
import { pulledEnough } from './useSheetDrag';

describe('pulling a sheet down', () => {
  it('closes on a long pull or a quick flick, whatever its height', () => {
    expect(pulledEnough(60, 130, 0.1)).toBe(true);
    expect(pulledEnough(170, 640, 0.1)).toBe(true);
    expect(pulledEnough(40, 640, 0.9)).toBe(true);
  });
  it('springs back after a small pull, or when the finger goes up again', () => {
    expect(pulledEnough(38, 130, 0.1)).toBe(false);
    expect(pulledEnough(100, 640, 0.1)).toBe(false);
    expect(pulledEnough(200, 640, -0.6)).toBe(false);
    expect(pulledEnough(10, 640, 2)).toBe(false);
  });
});
