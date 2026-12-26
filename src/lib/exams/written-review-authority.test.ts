import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

describe('written exam review authority', () => {
  const migration = read('supabase/migrations/20260929000096_version_written_exam_marking.sql');

  it('versions corrections and maps approved marks into central evidence', () => {
    expect(migration).toContain('grading_version integer not null default 1');
    expect(migration).toContain('version_written_exam_marking');
    expect(migration).toContain("when new.moderation_status = 'approved' then 'moderated'");
    expect(migration).toContain("evidence.evidence_type = 'exam_attempt'");
  });

  it('never approves an incompletely marked written exam', () => {
    expect(migration).toContain("moderation_status <> 'approved' or status = 'graded'");
  });
});
