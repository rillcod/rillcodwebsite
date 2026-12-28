// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AiFinanceBatchImportModal } from './AiFinanceBatchImportModal';
import { SpecialSettlementSheetPanel } from './SpecialSettlementSheetPanel';

let root: Root | null = null;
const show = (ui: React.ReactNode) => act(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  root.render(ui);
});
const press = (text: string) => act(async () => {
  const button = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes(text));
  if (!button) throw new Error(`No button "${text}"`);
  button.click();
});
const page = () => (document.body.textContent ?? '').replace(/\s+/g, ' ');

const KEY = 'rillcod_manual_collection_sheet_s1_2025_T3';
const saved = { uid: 'old', student_id: 'p1', full_name: 'Musa Ali', class_label: 'Basic 2', amount: 20000, receipt_no: '1', payment_date: '2026-05-05', on_system: true };
const list = () => JSON.parse(localStorage.getItem(KEY) || '[]') as Array<{ full_name: string }>;

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(KEY, JSON.stringify([saved]));
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} });
  vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(JSON.stringify(
    String(url).includes('finance-extract')
      ? {
        rows: [
          { student_name: 'ADA OBI', class_label: 'JSS 1', section: 'junior_secondary', term_number: '3', academic_year: '2025', amount: 20000, receipt_no: '2', payment_date: '2026-05-06' },
          { student_name: 'EFE OSAGI', class_label: 'SS 2', section: 'senior_secondary', term_number: '3', academic_year: '2025', amount: 20000, receipt_no: '3', payment_date: '2026-05-07' },
        ],
        unread: ['4 smudged line 20,000'],
      }
      : String(url).includes('collection_directory')
        ? { data: { students: [{ id: 'x1', portal_user_id: 'p9', full_name: 'Obi Ada', grade: 'JSS 1', section_class: null }, { id: 'x2', portal_user_id: 'p8', full_name: 'Efe Osagie', grade: 'SS 2', section_class: null }] } }
        : {},
  ), { status: 200 })));
});
afterEach(async () => {
  await act(async () => root?.unmount());
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

describe('choosing what to print', () => {
  const row = (name: string, cls: string, receipt: string) => ({ ...saved, uid: name, full_name: name, class_label: cls, receipt_no: receipt });
  const html = () => document.querySelector('iframe')!.getAttribute('srcdoc')!;
  const pressed = () => [...document.querySelectorAll('button[aria-pressed="true"]')].map((b) => b.textContent!.replace(/\s+/g, ' ').trim());
  const sheet = (school: string, extra = {}) => <SpecialSettlementSheetPanel schoolId={school} schoolName="Word of Faith" academicYear="2026" termNumber="1" onChangeYear={() => {}} {...extra} />;
  const fill = (school: string) => {
    const put = (key: string, rows: unknown[]) => localStorage.setItem(`rillcod_manual_collection_sheet_${school}_${key}`, JSON.stringify(rows));
    put('2025_T2', [row('Bola Two', 'Basic 1', '10')]);
    put('2025_T3', [row('Chidi Three', 'JSS 2', '11')]);
    put('2026_T1', [row('Dele One', 'Basic 3', '12'), row('Emeka One', 'JSS 1', '13')]);
  };

  it('keeps the terms and section picked when the page loads again', async () => {
    fill('a1');
    localStorage.setItem('rillcod_manual_collection_sheet_a1_2026_T2', JSON.stringify([row('Funke Two', 'JSS 1', '14')]));
    await show(sheet('a1'));
    await press('Secondary');
    await press('2nd Term');
    await press('1st Term');
    expect(pressed()).toEqual(['Secondary 1', '2nd Term 1']);
    await act(async () => root?.unmount());
    document.body.innerHTML = '';
    await show(sheet('a1'));
    expect(pressed()).toEqual(['Secondary 1', '2nd Term 1']);
    expect(html()).toContain('Funke Two');
    expect(html()).not.toContain('Emeka One');
  });

  it('prints every section and every term together, across two sessions', async () => {
    fill('a2');
    const onSaveStatements = vi.fn();
    const onDocumentPrinted = vi.fn();
    await show(sheet('a2', { onSaveStatements, onDocumentPrinted }));
    await press('Pick every term');
    await press('All sections');
    for (const name of ['Bola Two', 'Chidi Three', 'Dele One', 'Emeka One']) expect(html()).toContain(name);
    expect(html()).toContain('2025/2026 ACADEMIC SESSION');
    expect(html()).toContain('2026/2027 ACADEMIC SESSION');
    await press('Save without printing');
    const refs = onDocumentPrinted.mock.calls.map(([d]) => `${d.ownTerm.academicYear}-${d.ownTerm.termNumber}-${d.config.section}`);
    expect(refs).toEqual(['2025-2-primary', '2025-3-secondary', '2026-1-primary', '2026-1-secondary']);
    const saved = [...onDocumentPrinted.mock.calls.map(([d]) => d.ref), ...onSaveStatements.mock.calls[0][0].map((d: { ref: string }) => d.ref)];
    expect(new Set(saved).size).toBe(saved.length);
  });
});

describe('AI import to finished papers', () => {
  it('adds to the saved list, shows unread lines, and goes to the three papers', async () => {
    const onImportApplied = vi.fn();
    await show(<AiFinanceBatchImportModal open onClose={() => {}} schoolId="s1" schoolName="Word of Faith" academicYear="2025" termNumber="3" defaultRate="20000" currency="NGN" onImportApplied={onImportApplied} />);
    await press('Or paste text');
    await act(async () => {
      const box = document.querySelector('textarea')!;
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box, 'Ada Obi JSS 1 20,000');
      box.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await press('Read the pasted list');

    expect(page()).toContain('1 line could not be read');
    expect(page()).toContain('1 already saved, these will be added');
    expect(page()).toContain('Same person as Efe Osagie, SS 2?');
    await press('Yes');
    expect(page()).toContain('Everything was read clearly');
    await press('Save and see the papers');

    expect(list().map((r) => r.full_name).sort()).toEqual(['Ada Obi', 'Efe Osagie', 'Musa Ali']);
    expect(list().find((r) => r.full_name === 'Ada Obi')).toMatchObject({ student_id: 'p9', on_system: true });
    expect(onImportApplied).toHaveBeenCalledWith(expect.objectContaining({ openDestination: 'settlement', targetYear: '2025', targetTerm: '3', affectedTerms: ['3'] }));
  });

  it('opens on the imported section with SBS, CS and both settlement pages in one preview', async () => {
    localStorage.setItem(KEY, JSON.stringify([saved, { ...saved, uid: 'n', full_name: 'Ada Obi', class_label: 'JSS 1', receipt_no: '2' }]));
    await show(<SpecialSettlementSheetPanel schoolId="s1" schoolName="Word of Faith" academicYear="2025" termNumber="3" openOn={{ section: 'secondary', terms: ['3'] }} />);
    const html = document.querySelector('iframe')!.getAttribute('srcdoc')!;
    expect(html).toContain('Ada Obi');
    if (process.env.SET_SAMPLE) (await import('node:fs')).writeFileSync(process.env.SET_SAMPLE, html);
    expect(html).not.toContain('Musa Ali');
    expect(html).toMatch(/account statement/i);
    expect(html).toMatch(/collection schedule/i);
    expect(html).toMatch(/school facilities/i);
    expect(html).toMatch(/VICE-PRINCIPAL/i);
  });
});
