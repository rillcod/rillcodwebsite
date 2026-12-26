import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const read = (relativePath: string) => readFileSync(join(ROOT, relativePath), 'utf8');

describe('written exam result context', () => {
  it('preserves practice and unresolved attempts outside automatic results', () => {
    const migration = read('../supabase/migrations/20260929000106_keep_practice_written_exams_out_of_results.sql');

    expect(migration).toContain('zzz_apply_written_exam_result_eligibility');
    expect(migration).toContain("then 'recorded'");
    expect(migration).toContain("metadata ->> 'result_eligible'");
    expect(migration).toContain("new.moderation_status = 'approved'");
    expect(migration).not.toContain('delete from public.exam_attempts');
    expect(migration).not.toContain('raw_score =');
  });
});
