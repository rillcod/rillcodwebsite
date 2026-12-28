import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { countHere, hereOf } from '@/components/people/WhoIsHere';
import { headcount, loadStandings, onlyHere, standingOf, stillWithUs } from './standing';
import { getSessionBoundary } from './session-scope';

const start = getSessionBoundary().sessionStartMs;
const before = new Date(start - 24 * 86_400_000).toISOString();
const after = new Date(start + 5 * 86_400_000).toISOString();
const born = '2025-10-01T00:00:00Z';
const learner = (id: string, class_id = 'c1', extra = {}) => ({ id, class_id, is_active: true, created_at: born, enrollment_type: 'school', metadata: null, role: 'student', ...extra });
const row = (student_id: string, status: string, started_at: string, class_id = 'c1', reinstated_at: string | null = null) => ({ id: `${student_id}-${class_id}-${status}`, student_id, class_id, status, term_id: 't1', started_at, ended_at: null, reinstated_at });

const people = [
  learner('copied'), learner('back'), learner('gone'), learner('summer', 'c2', { enrollment_type: 'special' }),
  learner('holiday'), learner('new', 'c1', { created_at: after }), learner('running', 'c3', { enrollment_type: 'special' }),
];
const tables: Record<string, any[]> = {
  portal_users: people,
  class_term_rosters: [
    row('copied', 'active', before), row('back', 'active', before, 'c1', after), row('gone', 'withdrawn', after),
    row('summer', 'active', before, 'c2'), row('holiday', 'active', before), row('holiday', 'active', after, 'c3'), row('running', 'active', after, 'c3'),
  ],
  classes: [
    { id: 'c1', name: 'JSS1', school_id: 's1', academic_offerings: { enrollment_type: 'school', ends_on: null } },
    { id: 'c2', name: 'Summer School', school_id: 's1', academic_offerings: { enrollment_type: 'special', ends_on: '2020-09-04' } },
    { id: 'c3', name: 'Holiday club', school_id: 's1', academic_offerings: { enrollment_type: 'special', ends_on: '2999-01-01' } },
  ],
};
function db(broken = '') {
  return { from(table: string) {
    let rows = tables[table] ?? [];
    const chain: any = {
      select: () => chain, order: () => chain, eq: () => chain,
      in: (key: string, values: string[]) => { rows = rows.filter((one) => values.includes(one[key])); return chain; },
      range: (from: number, to: number) => { rows = rows.slice(from, to + 1); return chain; }, limit: () => chain, gt: () => chain,
      then: (ok: any, no: any) => Promise.resolve(table === broken ? { data: null, error: { message: 'down' } } : { data: rows, error: null }).then(ok, no),
    };
    return chain;
  } } as any;
}

describe('a class nobody teaches any more', () => {
  const boundary = getSessionBoundary();
  const row = { status: 'active', started_at: before };
  it('asks nothing about last session\'s names, and keeps whoever really came', () => {
    const kind = { type: 'school', endsOn: null };
    expect(standingOf({ id: 'a', is_active: true }, row, kind, boundary)).toBe('carryover_unconfirmed');
    expect(standingOf({ id: 'a', is_active: true }, row, { ...kind, closed: true }, boundary)).toBe('withdrawn');
    expect(standingOf({ id: 'a', is_active: true }, { ...row, reinstated_at: after }, { ...kind, closed: true }, boundary)).toBe('confirmed_current');
  });
});

describe('who is here this school year', () => {
  it('does not count a learner copied from last year until somebody says they are back', async () => {
    const said = await loadStandings(db(), people);
    expect(Object.fromEntries(said)).toEqual({
      copied: 'carryover_unconfirmed', back: 'confirmed_current', gone: 'withdrawn', summer: 'withdrawn',
      holiday: 'confirmed_current', new: 'confirmed_current', running: 'confirmed_current',
    });
  });

  it('gives three numbers that add up to everyone', async () => {
    const said = await loadStandings(db(), people);
    expect(headcount(said.values())).toEqual({ here: 4, check: 1, left: 2 });
    const shown = countHere(people.map((one) => ({ session_status: said.get(one.id) })));
    expect(shown).toEqual({ here: 4, check: 1, left: 2, all: 7 });
    expect(hereOf({ sessionStatus: null })).toBe('check');
  });

  it('keeps last year out of lessons and messages, and leavers out of the lists', async () => {
    expect((await onlyHere(db(), people)).map((one) => one.id)).toEqual(['back', 'holiday', 'new', 'running']);
    expect((await stillWithUs(db(), people)).map((one) => one.id)).toEqual(['copied', 'back', 'holiday', 'new', 'running']);
  });

  it('says nothing at all when the register cannot be read', async () => {
    await expect(loadStandings(db('class_term_rosters'), people)).rejects.toThrow('register');
  });

  it('is the only place that decides, for every page that counts or messages learners', () => {
    for (const file of [
      'src/app/api/portal-users/route.ts', 'src/app/api/records/route.ts', 'src/app/api/classes/route.ts', 'src/app/api/dashboard/stats/route.ts', 'src/app/api/crm/contacts/route.ts',
      'src/app/api/reports/coverage/route.ts', 'src/app/api/project-groups/teams/route.ts', 'src/lib/teams/term-teams.ts', 'src/lib/live-sessions/notify.ts', 'src/lib/assignments/notifications.ts',
      'src/lib/whatsapp/audience.ts', 'src/lib/curriculum/milestone-digest.ts', 'src/lib/finance/load-who-paid.ts', 'src/lib/school/load-picture.ts', 'src/lib/analytics/needs-help.ts',
    ]) {
      const source = readFileSync(file, 'utf8');
      expect(source, file).toContain("from '@/lib/academic/standing'");
      expect(source, file).not.toMatch(/classifyStudentSessionStatus\(/);
    }
  });
});

describe('an open window is never under the top bar', () => {
  const css = readFileSync('src/app/globals.css', 'utf8');
  it('lets the page animation end, and lowers the bar while a window is open', () => {
    expect(css).toContain('app-page-enter var(--duration-fast) var(--ease-out-expo) backwards');
    expect(css).toMatch(/\.app-shell-scroll:has\([^{]+> header \{\s*z-index: 0 !important;/);
  });
});
