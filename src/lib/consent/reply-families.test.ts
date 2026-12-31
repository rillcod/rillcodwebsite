import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/sync/student-parent-identity', () => ({ correctChildFromForm: vi.fn() }));
vi.mock('@/lib/parents/links', () => ({ isParentLinkConflict: () => false, syncExplicitParentStudentLink: vi.fn() }));
vi.mock('@/lib/consent/lead-child-links', () => ({ upsertLeadChildLink: vi.fn() }));
vi.mock('@/lib/audit/log', () => ({ logAudit: vi.fn() }));
import { waitingChildren } from './reply-families';

const cls = (id: string, name: string) => ({ id, name, school_id: 's', status: 'active' }) as any;
const classes = [cls('low', 'Regila · Young Innov · Basic 1-3'), cls('high', 'Regila · Young Innov · Basic 4-6')];
const now = new Date().toISOString();
const lead = (id: string, children: object[], over = {}) => ({ id, email: 'mum@x.test', school_id: 's', matched_school_id: null, matched_parent_id: null, submitted_at: now, status: 'new', response_data: { parent_name: 'Mrs Obi', parent_email: 'mum@x.test', parent_whatsapp: '+2348031234567', children }, ...over });
const ada = { id: 'ada', rowId: 'r-ada', full_name: 'Adaeze Chioma Obi', school_id: 's', parent_phone: null, parent_email: null, grade: 'Basic 4', class_id: 'high' };
const list = (over: any) => waitingChildren({ leads: [], learners: [ada], parents: [], heldBy: new Map(), closed: new Set(), refused: new Set(), joinedAlone: new Set(), ...over }, classes, new Map([['s', 'Regila School']]));

describe('children waiting on forms', () => {
  it('offers the learner we have, and a class for a new brother', () => {
    const rows = list({ leads: [lead('f', [{ name: 'Adaeze Chioma Obi', class: 'Basic 4', age: '9' }, { name: 'Ikenna Paul Obi', class: 'Basic 2', age: '7' }])] });
    expect(rows).toMatchObject([
      { does: 'join', alone: false, looksLike: [{ id: 'ada', shouldBe: null }] },
      { does: 'add', classId: 'low', grade: 'Basic 2', looksLike: [] },
    ]);
  });
  it('asks once for a child sent on two forms, and never for one already closed or not coming', () => {
    const kid = [{ name: 'Ikenna Paul Obi', class: 'Basic 2', age: '7' }];
    expect(list({ leads: [lead('f', kid), lead('g', kid)] })).toHaveLength(1);
    expect(list({ leads: [lead('f', kid)], closed: new Set(['f:0']) })).toEqual([]);
    expect(list({ leads: [lead('f', kid, { status: 'lost' })] })).toEqual([]);
  });
  it('tells staff when the parent wrote another school', () => {
    const rows = waitingChildren({ leads: [lead('f', [{ name: 'Ikenna Paul Obi', class: 'Basic 2', age: '7' }], { matched_school_id: 't' })], learners: [ada], parents: [], heldBy: new Map(), closed: new Set(), refused: new Set(), joinedAlone: new Set() }, classes, new Map([['s', 'Regila School'], ['t', 'Testa School']]));
    expect(rows[0].note).toBe('The parent wrote another school: Testa School.');
  });
  it('brings the starting level from the assessment', () => {
    expect(list({ leads: [lead('f', [{ name: 'Ikenna Paul Obi', class: 'Basic 2', age: '7', reading: 'yes', computer: 'yes', coding: 'yes' }])] })[0].start?.level).toBe(2);
  });
});
