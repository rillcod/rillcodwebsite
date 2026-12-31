import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { cardHolders, designFor } from './class-cards';
import { buildCardConfig } from './card-config';
import { buildBulkPrintHtml, cardSheet } from './printCard';

describe('cards printed from the class', () => {
  it('puts the login of each learner on their own card, once each', () => {
    const cards = cardHolders([{ id: 'b', full_name: 'Testa Learner', grade: 'JSS 1' }, { id: 'a', full_name: 'Demo Pupil', grade: 'JSS 1' }, { id: 'b', full_name: 'Testa Learner', grade: 'JSS 1' }],
      [{ id: 'b', email: 'testa@rillcod.com', temp_password: 'pw' }], { className: 'JSS 1-3', school: 'Sample School' });
    expect(cards).toHaveLength(2);
    expect(cards.find((one) => one.id === 'b')).toMatchObject({ email: 'testa@rillcod.com', temp_password: 'pw', school_name: 'Sample School', section_class: 'JSS 1-3' });
    expect(cards.find((one) => one.id === 'a')).toMatchObject({ email: null, temp_password: null });
  });
  it('leaves the login off an ID card, and only that', () => {
    const design = buildCardConfig(null, 'student');
    const off = designFor(design, { login: false }).fields.filter((one) => !one.visible).map((one) => one.key);
    expect(off).toEqual(expect.arrayContaining(['email', 'password']));
    expect(off).not.toContain('qr');
  });
  it('is landscape when no design is saved', () => { const { width, height } = cardSheet(buildCardConfig(null, 'student'), { fixedSize: true }); expect(width).toBeGreaterThan(height); });
  it('makes larger cards that still fit the same sheet', () => {
    for (const size of [{ width: '85.6mm', height: '56mm' }, { width: '54mm', height: '85.6mm' }, { width: '70mm', height: '100mm' }]) {
      const usual = cardSheet(size, { fixedSize: true }); const large = cardSheet(size, { fixedSize: true, large: true });
      expect(large.perSheet).toBe(usual.perSheet);
      expect(large.width * large.zoom * large.cols + large.gap * (large.cols - 1)).toBeLessThanOrEqual(196);
      expect(large.height * large.zoom * large.rows + large.gap * (large.rows - 1)).toBeLessThanOrEqual(271);
    }
  });
  it('gives an untouched old design readable sizes, and keeps sizes a person chose', () => {
    const typo = buildCardConfig({ typo: { fieldValue: { fontSize: '2.1mm', color: '#123456' }, studentName: { fontSize: '5mm' } } }, 'student').typo;
    expect(typo.fieldValue).toMatchObject({ fontSize: '2.5mm', color: '#123456' });
    expect(typo.studentName.fontSize).toBe('5mm');
  });
  it('prints what the design says, with the login of each learner', async () => {
    const design = { ...buildCardConfig(null, 'student'), checkNote: 'Keep <b>safe</b>', fields: buildCardConfig(null, 'student').fields.map((one) => (one.key === 'qr' ? { ...one, visible: false } : one)) };
    const people = [{ id: 'a', full_name: 'Testa Learner', email: 'testa@rillcod.com', temp_password: 'Rillcod@1234', role_label: 'Student' }, { id: 'b', full_name: 'Demo Pupil', role_label: 'Student' }];
    const html = await buildBulkPrintHtml(people, design as never, 'https://example.com', { fixedSize: true });
    expect(html).toContain('Rillcod@1234');
    expect(html).toContain('Ask your teacher');
    expect(html).toContain('Keep &lt;b&gt;safe&lt;/b&gt;');
    expect(html).toContain('window.print()');
    const look = await buildBulkPrintHtml(people, design as never, 'https://example.com', { fixedSize: true, look: 'card' });
    expect(look).not.toContain('window.print()');
    expect(look).toContain('Demo Pupil');
    expect(look).not.toContain('Testa Learner');
  });
  it('never sends a teacher to the Card Studio, which only the office can open', () => {
    for (const page of ['src/app/dashboard/classes/[id]/page.tsx', 'src/components/classes/AddLearners.tsx']) expect(readFileSync(page, 'utf8'), page).not.toContain('/dashboard/card-studio');
  });
});
