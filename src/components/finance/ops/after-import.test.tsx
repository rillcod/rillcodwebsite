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
          { student_name: 'EFE OSA', class_label: 'SS 2', section: 'senior_secondary', term_number: '3', academic_year: '2025', amount: 20000, receipt_no: '3', payment_date: '2026-05-07' },
        ],
        unread: ['4 smudged line 20,000'],
      }
      : {},
  ), { status: 200 })));
});
afterEach(async () => {
  await act(async () => root?.unmount());
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

describe('AI import to finished papers', () => {
  it('adds to the saved list, shows unread lines, and goes to the three papers', async () => {
    const onImportApplied = vi.fn();
    await show(<AiFinanceBatchImportModal open onClose={() => {}} schoolId="s1" schoolName="Word of Faith" academicYear="2025" termNumber="3" defaultRate="20000" currency="NGN" onImportApplied={onImportApplied} />);
    await press('Or Paste Text');
    await act(async () => {
      const box = document.querySelector('textarea')!;
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box, 'Ada Obi JSS 1 20,000');
      box.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await press('Extract Pasted Rows');

    expect(page()).toContain('1 line could not be read');
    expect(page()).toContain('1 already saved, these will be added');
    await press('see SBS + CS + Settlement');

    expect(list().map((r) => r.full_name).sort()).toEqual(['Ada Obi', 'Efe Osa', 'Musa Ali']);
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
