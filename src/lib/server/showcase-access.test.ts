import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));
vi.mock('@/lib/server/teacher-class-scope', () => ({ getTeacherClassScope: async () => ({ classIds: ['c1'] }) }));
import { classOf, manages, maySee, type Entry, type Me } from './showcase-access';

const post = (part: Partial<Entry> = {}): Entry => ({ item_type: 'class', is_published: false, school_id: 's1', class_id: 'c1', portal_users: null, ...part });
const who = (part: Partial<Me> = {}): Me => ({ id: 'x', role: 'student', school_id: 's1', class_id: 'c1', ...part });

describe('who may see a class photo or video', () => {
  it('stays with the class and the school until it is put on the website', () => {
    expect(maySee(who(), post())).toBe(true);
    expect(maySee(who({ role: 'school', class_id: null }), post())).toBe(true);
    expect(maySee(who({ class_id: 'c2' }), post())).toBe(false);
    expect(maySee(who({ class_id: null }), post({ class_id: null }))).toBe(false);
    expect(maySee(who({ school_id: 's2' }), post())).toBe(false);
    expect(maySee(who({ role: 'school', school_id: 's2' }), post())).toBe(false);
    expect(maySee(who({ class_id: 'c2' }), post({ is_published: true }))).toBe(true);
  });
  it('never shows a learner’s film that was taken down', () => {
    expect(maySee(who(), post({ item_type: 'project' }))).toBe(false);
    expect(maySee(who({ role: 'school' }), post({ item_type: 'project' }))).toBe(false);
  });
  it('is managed by the class teacher, or an administrator', async () => {
    expect((await manages({}, who({ role: 'teacher' })))('c1')).toBe(true);
    expect((await manages({}, who({ role: 'teacher' })))('c2')).toBe(false);
    expect((await manages({}, who({ role: 'teacher' })))(null)).toBe(false);
    expect((await manages({}, who({ role: 'school' })))('c1')).toBe(false);
    expect((await manages({}, who({ role: 'admin' })))(null)).toBe(true);
    expect(classOf(post({ class_id: null, portal_users: { class_id: 'c9' } }))).toBe('c9');
  });
});
