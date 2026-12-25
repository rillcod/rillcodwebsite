import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const rolloutPage = readFileSync(
  join(process.cwd(), 'src/components/curriculum/ReleaseWorkspace.tsx'),
  'utf8',
);

describe('rollout page guards', () => {
  it('offers the audience as a fixed choice rather than free text', () => {
    expect(rolloutPage).toContain('audienceOptions.map');
    expect(rolloutPage).toContain('DEFAULT_AUDIENCE_LABEL');
  });

  it('keeps every already-published audience selectable', () => {
    // Dropping a label that a live edition uses would orphan that edition.
    expect(rolloutPage).toContain('for (const direction of directions)');
  });

  it('offers the level names this school actually uses', () => {
    // Nursery / KG / Basic / JSS / SS are the bands real classes are banded by;
    // invented groupings would not line up with any class on the system.
    for (const band of ['Nursery 1-3', 'Basic 1-3', 'Basic 4-6', 'JSS 1-3', 'SS 1-3']) {
      expect(rolloutPage).toContain(band);
    }
  });

  it('does not reword the stored label that live editions already carry', () => {
    // Friendlier wording belongs in the option text, not in the stored value:
    // changing the value would unmatch every edition published under it.
    expect(rolloutPage).toContain("const DEFAULT_AUDIENCE_LABEL = 'All assigned learner levels'");
  });

  it('never starts on a hardcoded academic session', () => {
    // It used to open on '2026/2027' while every release was 2025/2026, so the
    // page matched nothing and publishing created a parallel future edition.
    expect(rolloutPage).not.toContain("useState('2026/2027')");
  });

  it('refuses to review or publish until the real session is known', () => {
    expect(rolloutPage).toContain('if (!session) {');
    expect(rolloutPage).toContain('there is no session to publish to');
  });
});
