// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LearnerListPanel } from './LearnerListPanel';

let root: Root | null = null;
const show = (ui: React.ReactNode) => act(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  root = createRoot(document.body.appendChild(document.createElement('div')));
  root.render(ui);
});
const press = (text: string) => act(async () => {
  const button = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes(text));
  if (!button) throw new Error(`No button "${text}"`);
  button.click();
});
const box = (label: string) => document.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
const type = (label: string, text: string) => act(async () => {
  const el = box(label);
  const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, text);
  el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
});
const page = () => (document.body.textContent ?? '').replace(/\s+/g, ' ');
const key = (period: string) => `rillcod_manual_collection_sheet_s1_${period}`;
const list = (period: string) => JSON.parse(localStorage.getItem(key(period)) || '[]') as Array<Record<string, unknown>>;
const row = (name: string, cls: string, receipt = '') => ({ uid: name, student_id: null, full_name: name, class_label: cls, amount: 20000, receipt_no: receipt, payment_date: '2026-02-02', on_system: false });

const panel = (extra = {}) => (
  <LearnerListPanel
    schoolId="s1" schoolName="Word of Faith" academicYear="2025" termNumber="2" defaultRate="20000" currency="NGN"
    preparedBy="Office" bankAccounts={[]} logoSrc="/logo.png" onImport={() => {}} onChangePeriod={() => {}} onSeePapers={() => {}} {...extra}
  />
);

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
    data: { students: [
      { id: 'x1', portal_user_id: 'p1', full_name: 'Ada Obi', grade: 'JSS 1', section_class: null, existing_receipt_no: 'RC-7', existing_amount: 25000, existing_paid_on: '2026-02-10' },
      { id: 'x2', portal_user_id: 'p2', full_name: 'Bola Ade', grade: 'Basic 2', section_class: null },
    ] },
  }), { status: 200 })));
});
afterEach(async () => {
  await act(async () => root?.unmount());
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

describe('the learner list', () => {
  it('adds a typed learner to their portal account, with no wrong date for a past term', async () => {
    await show(panel());
    await type("Learner's name", 'bola ade');
    await type('Receipt number', 'WOF-009');
    await act(async () => { document.querySelector('form')!.requestSubmit(); });
    expect(list('2025_T2')).toEqual([expect.objectContaining({ full_name: 'Bola Ade', student_id: 'p2', class_label: 'Basic 2', amount: 20000, receipt_no: 'WOF-009', payment_date: '' })]);
    expect(box('Receipt number').value).toBe('WOF-010');
  });

  it('brings in what was paid on the portal, and can take it back', async () => {
    localStorage.setItem(key('2025_T2'), JSON.stringify([row('Musa Ali', 'Basic 1', '1')]));
    await show(panel());
    expect(page()).toContain('1 learner paid on the portal this term and is not on this list');
    await press('Bring them in');
    expect(list('2025_T2').map((r) => [r.full_name, r.receipt_no, r.amount])).toEqual([['Musa Ali', '1', 20000], ['Ada Obi', 'RC-7', 25000]]);
    expect(page()).not.toContain('Bring them in');
  });

  it('opens the papers on the same section, for every term in both sessions', async () => {
    localStorage.setItem(key('2025_T2'), JSON.stringify([row('Musa Ali', 'Basic 1'), row('Efe Osa', 'JSS 2')]));
    localStorage.setItem(key('2025_T3'), JSON.stringify([row('Chidi Eze', 'JSS 2')]));
    localStorage.setItem(key('2026_T1'), JSON.stringify([row('Dele Uche', 'JSS 3')]));
    const onSeePapers = vi.fn();
    await show(panel({ onSeePapers }));
    await press('Secondary');
    expect(page()).not.toContain('Musa Ali');
    await press('Next: see and print');
    expect(onSeePapers).toHaveBeenLastCalledWith({ year: '2025', terms: ['2'], others: {}, section: 'secondary' });
    await press('See every term');
    await press('Next: see and print');
    expect(onSeePapers).toHaveBeenLastCalledWith({ year: '2025', terms: ['2', '3'], others: { 2026: ['1'] }, section: 'secondary' });
  });

  it('never puts an old copy over the live list by itself', async () => {
    localStorage.setItem(key('2025_T2'), JSON.stringify([row('Musa Ali', 'Basic 1'), row('Efe Osa', 'JSS 2')]));
    await show(panel({ recalledEntries: [row('Musa Ali', 'Basic 1')], editingRef: 'SBS-1', onSaveEdited: () => {} }));
    expect(page()).toContain('SBS-1 was made with 1 learner');
    expect(list('2025_T2')).toHaveLength(2);
    await press('Put that list back');
    expect(list('2025_T2')).toHaveLength(1);
  });

  it('numbers only the blank receipts', async () => {
    localStorage.setItem(key('2025_T2'), JSON.stringify([row('Ade A', 'Basic 1'), row('Ben B', 'Basic 1', 'X-1'), row('Cee C', 'Basic 1')]));
    await show(panel());
    await press('Fill many at once');
    await act(async () => {
      const el = document.querySelector<HTMLInputElement>('input[placeholder="WOF-001"]')!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, 'W-05');
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await press('Number the blank ones');
    expect(list('2025_T2').map((r) => r.receipt_no)).toEqual(['W-05', 'X-1', 'W-06']);
  });
});
