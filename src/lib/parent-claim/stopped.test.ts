import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/parent-claim/complete', () => ({ completeParentClaim: vi.fn() }));
vi.mock('@/lib/crm/intake-capture', () => ({ captureIntakeLead: vi.fn() }));
import { stoppedClaims, type Attempt } from './stopped';

const child = { id: 'ada', rowId: 'r-ada', full_name: 'Ada Obi', school_name: 'Regila' };
const tried = (email: string, day: string, over: Partial<Attempt> = {}): Attempt => ({ student_id: 'ada', email, phone: '08031234567', action: 'code_sent', note: 'Parent claim started — Mrs Obi (Mother) — code sent via email', created_at: `2026-11-${day}`, ...over });
const find = (attempts: Attempt[], parents: any[] = [], held: string[] = []) => stoppedClaims({ attempts, children: [child], parents, held: new Set(held) });

describe('parents who stopped halfway', () => {
  it('shows one parent once, on the last email they typed', () => {
    const found = find([tried('mum@gmial.com', '01'), tried('Mum@gmail.com', '02', { action: 'otp_failed', note: 'Wrong OTP entered' })]);
    expect(found).toMatchObject([{ email: 'mum@gmail.com', name: 'Mrs Obi', relationship: 'Mother', learnerName: 'Ada Obi', parentId: null }]);
  });
  it('uses the account they already have, but never guesses between two on one phone', () => {
    const mum = { id: 'p1', full_name: 'Mrs Obi', email: 'old@x.test', phone: '+2348031234567' };
    expect(find([tried('new@x.test', '01')], [mum])).toMatchObject([{ parentId: 'p1', parentEmail: 'old@x.test' }]);
    expect(find([tried('new@x.test', '01')], [mum, { ...mum, id: 'p2', email: 'b@x.test' }])).toMatchObject([{ parentId: null }]);
  });
  it('stays off the list after "Not the parent", until the parent tries again', () => {
    const list = (day: string) => stoppedClaims({ attempts: [tried('mum@x.test', day)], children: [child], parents: [], held: new Set(), aside: new Map([['ada:mum@x.test', '2026-11-05']]) });
    expect(list('01')).toEqual([]);
    expect(list('09')).toHaveLength(1);
  });
  it('leaves out a child who already has a parent', () => {
    expect(find([tried('mum@x.test', '01')], [], ['r-ada'])).toEqual([]);
  });
});
