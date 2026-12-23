import { describe, expect, it, vi } from 'vitest';
import { buildClassPromotionPlan } from './class-promotion';
import { classGradeRange, isClosedClass } from './naming';
import { studentDueForSessionTrack } from './promotion-due-intelligence';
import { promotionSession, settledForPromotion } from './session-promotion-policy';
import { getSessionBoundary } from '@/lib/academic/session-scope';

const ensure = vi.hoisted(() => vi.fn(async () => 'real-class'));
vi.mock('@/lib/summer-school/onboard', () => ({ ensureClassWithTutor: ensure }));

const live = (termLabel: string) => ({ ...getSessionBoundary('2026/2027'), termLabel });
const old = { is_active: true, created_at: '2026-05-02', enrollment_type: 'school', metadata: {} };
const oldRow = { status: 'active', started_at: '2026-08-08T20:12:02Z', reinstated_at: null };
const cls = (id: string, name: string, over: object = {}) => ({ id, name, school_id: 's', program_id: 'p', teacher_id: 'glory', status: 'active', ...over });

describe('moving a class up', () => {
  it('goes by the class name when the stored grade is out of date', () => {
    expect(classGradeRange({ name: 'Gabus · Young Innov · Basic  4', band_lvl: 'Basic', band_low: 5, band_high: 5 })).toMatchObject({ low: 4, high: 4 });
    expect(classGradeRange({ name: 'Key · Basic 1 - 6', band_lvl: 'Basic', band_low: 4, band_high: 6 })).toMatchObject({ low: 1, high: 6 });
    expect(classGradeRange({ name: 'Summer School 2026', band_lvl: 'JSS', band_low: 1, band_high: 3 })).toMatchObject({ lvl: 'JSS' });
    const b4 = cls('b4', 'Gabus · Young Innov · Basic 4', { band_lvl: 'Basic', band_low: 5, band_high: 5, qa_grade_band: 'Basic 5' });
    const b5 = cls('b5', 'Gabus · Young Innov · Basic 5', { band_lvl: 'Basic', band_low: 6, band_high: 6, qa_grade_band: 'Basic 6' });
    const plan = buildClassPromotionPlan({ sourceClass: b4, schoolClasses: [b4, b5], students: [{ id: 'a', grade: 'Basic 4' }] });
    expect(plan.source_grade_anchor).toBe('Basic 4');
    expect(plan.moves[0]).toMatchObject({ to_grade: 'Basic 5', destination_class_id: 'b5' });
  });

  it('never sends anyone to a closed class, and prefers the closest one', () => {
    const src = cls('b4', 'X · Basic 4');
    const classes = [src, cls('gone', 'X · Basic 5', { status: 'completed' }), cls('wide', 'A · Basic 1-6'), cls('b5', 'X · Basic 5')];
    expect(isClosedClass(classes[1])).toBe(true);
    expect(buildClassPromotionPlan({ sourceClass: src, schoolClasses: classes, students: [{ id: 'a', grade: 'Basic 4' }] }).moves[0].destination_class_id).toBe('b5');
  });

  it('keeps a learner in a class that already covers the next grade', () => {
    const src = cls('teen', 'Sunflower · Teen Dev · JSS 1-3');
    const ai = cls('ai', 'Sunflower · Ai · JSS 1-3', { program_id: 'other' });
    const go = (list: any[]) => buildClassPromotionPlan({ sourceClass: src, schoolClasses: list, students: [{ id: 'a', grade: 'JSS 1' }] }).moves[0].destination_class_id;
    expect(go([ai, src])).toBe('teen');
    expect(go([ai, src, cls('jss2', 'Sunflower · Teen Dev · JSS 2')])).toBe('jss2');
  });

  it('moves a learner up once a session, even in a class that covers several grades', () => {
    const now = live('First Term');
    expect(settledForPromotion(old, oldRow, now)).toBeNull();
    const moved = { ...old, metadata: { promoted_session: promotionSession(now), rollover_session: promotionSession(now) } };
    const settled = settledForPromotion(moved, oldRow, now);
    expect(settled).toBe('Already moved up for 2026/2027');
    const src = cls('jss', 'X · Teen Dev · JSS 1-3');
    const run = (includeSettled?: boolean) => buildClassPromotionPlan({ sourceClass: src, schoolClasses: [src], students: [{ id: 'a', grade: 'JSS 2', settled }], includeSettled });
    expect(run()).toMatchObject({ promotable_count: 0, skipped_count: 1 });
    expect(run(true).moves[0]).toMatchObject({ to_grade: 'JSS 3', skipped: false });
    expect(studentDueForSessionTrack('jss_to_ss', { grade: 'JSS 3', settled }, null)).toBe(false);
    expect(studentDueForSessionTrack('jss_to_ss', { grade: 'JSS 3', settled: null }, null)).toBe(true);
  });

  it('leaves a new learner in the grade they joined, until Third Term', () => {
    const joined = { ...old, created_at: '2026-12-15' };
    expect(settledForPromotion(joined, null, live('First Term'))).toBe('Already placed for 2026/2027');
    expect(promotionSession(live('Third Term'))).toBe('2027/2028');
    expect(settledForPromotion(joined, null, live('Third Term'))).toBeNull();
  });

  it('puts a learner known only by grade in the class for that grade', async () => {
    const { resolveClassForStudent } = await import('./resolve-or-create');
    const insert = vi.fn();
    const chain: any = { insert, maybeSingle: async () => ({ data: null }) };
    for (const step of ['select', 'eq', 'in', 'not', 'limit']) chain[step] = () => chain;
    const result = await resolveClassForStudent({ from: () => chain } as any, 's', null, ['Basic 3']);
    expect(result.id).toBe('real-class');
    expect(ensure).toHaveBeenCalledWith(expect.anything(), 's', '', 'Young Innovators', undefined, 'Basic 3');
    expect(insert).not.toHaveBeenCalled();
  });
});
