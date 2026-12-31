import { ResultLearnerList } from './ResultLearnerList';
import React from 'react';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ReportAppearanceControls } from './ReportAppearanceControls';

describe('report review controls', () => {
  it.each(['standard', 'modern', 'printable'] as const)('keeps %s layout available with clear labels', template => {
    const html = renderToStaticMarkup(<ReportAppearanceControls template={template} style="executive" onTemplateChange={() => {}} onStyleChange={() => {}} />);
    expect(html).toContain('Report appearance');
    expect(html).toContain('Print-friendly');
    expect(html).toContain(`value="${template}" selected=""`);
    expect(html.includes('Gold')).toBe(template === 'modern');
    expect(html).not.toContain('<details open');
  });
  it('keeps grade above actions and does not trap mobile actions in a hidden sideways row', () => {
    const page = readFileSync('src/app/dashboard/results/page.tsx', 'utf8');
    expect(page.indexOf('<PublishedResultSummary')).toBeLessThan(page.indexOf('aria-label="Report actions"'));
    expect(page).toContain('!loadingReport && reportToDisplay && <PublishedResultSummary');
    expect(page).toContain('Show payment notice');
    expect(page).toContain('Email history');
    expect(page).not.toContain('flex flex-nowrap items-center gap-1 overflow-x-auto pb-0.5');
    expect(page).toContain('isEditor && (selectedStudent || selectedReport)');
  });
  it('places the saved grade beside each student name and exposes failed lookups', () => {
    const page = readFileSync('src/app/dashboard/results/page.tsx', 'utf8');
    // Checked on the page itself: the grade chart is there with the list and with a report open.
    expect(page).toContain('{gradeChart(setGradeBand)}');
    expect(page).toContain('Retry grades');
    expect(page).toContain("unloadedGradeIds.has(s.id) ? 'unknown' : 'none'");
    const row = { id: 'a', name: 'Ada Obi', className: 'JSS 1', schoolName: 'Greenfield', email: null, parentEmail: null, grade: 'B3', score: 66, status: 'published' as const, extraDrafts: 0, movedTo: null };
    const nothing = () => {};
    const html = renderToStaticMarkup(<ResultLearnerList
      rows={[row, { ...row, id: 'b', name: 'Obi Ada', grade: null, score: null, status: 'unknown' as const }]}
      wide openId={null} selected={new Set()} sortBy="name" sortDir="asc" showSchool={false} empty=""
      onSort={nothing} onOpen={nothing} onOpenDraft={nothing} onTick={nothing}
    />);
    expect(html).toContain('aria-label="Grade B3"');
    expect(html).toContain('Not loaded');
    expect(html).not.toContain('No report');
    // A failed read marks the affected students; it is never shown as "No report".
    expect(page).toContain('setTermLoadError(termResult.error)');
    expect(page).toContain('setUnloadedGradeIds(new Set(termResult.error ? studs.map((s) => s.id) : cohortFailed ? cohortIds : []))');
  });
});
