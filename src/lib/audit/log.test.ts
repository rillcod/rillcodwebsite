import { afterEach, describe, expect, it, vi } from 'vitest';
import { logAudit } from './log';

describe('logAudit', () => {
  afterEach(() => vi.restoreAllMocks());

  it('writes both actor columns and reports success', async () => {
    let inserted: Record<string, unknown> | null = null;
    const db = {
      from: () => ({
        insert: async (value: Record<string, unknown>) => {
          inserted = value;
          return { error: null };
        },
      }),
    };

    const success = await logAudit(db as any, {
      action: 'grade_submission',
      actorId: 'teacher-1',
      resourceType: 'assignment_submission',
      resourceId: 'submission-1',
    });

    expect(success).toBe(true);
    expect(inserted).toMatchObject({
      actor_id: 'teacher-1',
      user_id: 'teacher-1',
      resource_id: 'submission-1',
      record_id: 'submission-1',
    });
  });

  it('makes a rejected database audit visible without breaking the action', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const db = {
      from: () => ({ insert: async () => ({ error: { message: 'audit unavailable' } }) }),
    };

    await expect(logAudit(db as any, { action: 'publish_result' })).resolves.toBe(false);
    expect(console.error).toHaveBeenCalledWith(
      '[logAudit] database write failed (non-fatal):',
      'audit unavailable',
    );
  });

  it('extracts IP and User-Agent automatically when request is passed', async () => {
    let inserted: Record<string, unknown> | null = null;
    const db = {
      from: () => ({
        insert: async (value: Record<string, unknown>) => {
          inserted = value;
          return { error: null };
        },
      }),
    };
    const req = new Request('https://rillcod.com/api/test', {
      headers: {
        'cf-connecting-ip': '102.89.10.5',
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0) Chrome/126.0.0.0',
      },
    });
    await logAudit(db as any, {
      action: 'school_updated',
      actorId: 'admin-1',
      request: req,
    });
    expect(inserted).toMatchObject({
      ip_address: '102.89.10.5',
      user_agent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/126.0.0.0',
    });
  });
});
