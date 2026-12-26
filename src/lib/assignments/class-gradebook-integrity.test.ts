import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const classPage = readFileSync(join(ROOT, 'app/dashboard/classes/[id]/page.tsx'), 'utf8');
const marksList = readFileSync(join(ROOT, 'components/classes/ClassworkMarks.tsx'), 'utf8');

describe('class gradebook integrity', () => {
  it('types marks in one place, through the shared grade route', () => {
    expect(classPage).toContain('<ClassworkMarks');
    expect(classPage).not.toContain('defaultValue={score');
    expect(marksList).toContain('/api/assignments/${target.id}/grade');
    expect(marksList).toContain('feedback: old.feedback ?? null');
    expect(marksList).toContain('expected_version: old.version');
  });

  it('sends only what changed, so an untouched empty box records nothing', () => {
    expect(marksList).toContain('typed[row.id] !== undefined && typed[row.id] !== recorded(row.id)');
  });

  it('keeps the typed mark and names the learner when a save fails', () => {
    expect(marksList).toContain('kept[learner.id] = typed[learner.id]');
    expect(marksList).toContain('Not saved for');
  });
});
