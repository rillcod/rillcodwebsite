import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const builder = readFileSync(join(ROOT, 'app/dashboard/reports/builder/page.tsx'), 'utf8');
const learner = readFileSync(join(ROOT, 'components/reports/builder/LearnerScreen.tsx'), 'utf8');
const screens = readFileSync(join(ROOT, 'components/reports/builder/ResultScreens.tsx'), 'utf8');
const results = readFileSync(join(ROOT, 'app/dashboard/results/page.tsx'), 'utf8');
const flow = readFileSync(join(ROOT, 'components/reports/LearnerReportFlowStrip.tsx'), 'utf8');

describe('result builder operational workflow', () => {
  it('advertises and implements grade-aware student search', () => {
    // One row is built for every list, and both searches read its name, grade and email.
    expect(builder).toContain("s.grade_level || s.grade || 'No grade yet'");
    expect(builder).toContain("email: s.email || ''");
    for (const screen of [learner, screens]) expect(screen).toContain('searchPeople(others, words)');
  });

  it('shows the selected learner grade in the compact mobile selector', () => {
    expect(builder).toContain("profileGrade || (selectedStudent as any).grade_level].filter(Boolean).join(' · ')");
    expect(learner).toContain("placeholder={open ? 'Type a name or grade' : name}");
  });

  it('saves dirty work before returning to the owning workflow', () => {
    expect(builder).toContain('const returnToRoster = async () =>');
    expect(builder).toContain('if (await saveBeforeLeaving()) leaveLearner();');
    expect(builder).toContain('router.push(returnToPrepareHref)');
    expect(builder).toContain('router.push(returnToResultsHref)');
  });

  it('surfaces browser-position and academic-period failures', () => {
    expect(builder).toContain('Server-saved report drafts are unchanged.');
    expect(builder).toContain('Re-select the reporting period before saving.');
    expect(builder).toContain('Dismiss report writer error');
    expect(builder).not.toMatch(/catch\s*\{\s*\/\*\s*ignore\s*\*\/\s*\}/);
  });

  it('lets a returning teacher reopen the exact canonical record', () => {
    expect(builder).toContain('Find old report');
    expect(builder).toContain('<SavedReportFinder');
    // Returning opens the report that was open, with the page's current state.
    expect(builder).toContain('latest.current?.openReport(place)');
    expect(builder).toContain('_reportId: existingReport?.id ?? null');
    expect(builder).toContain("reportId: report.id");
    expect(builder).toContain("report.is_published ? 'publish' : 'write'");
    expect(builder).toContain('Open draft');
    expect(results).toContain("params.set('report', r.id)");
    expect(results).toContain('Open another report for this student');
  });

  it('asks for the course instead of taking the first one in the programme', () => {
    expect(builder).not.toContain('return scoped[0];\n            }\n        }\n        return null;');
    expect(builder).toContain('Which course is this class doing?');
  });

  it('presents one focused 3-step Grading-to-Results workflow without extra shortcuts', () => {
    expect(flow).toContain("label: 'Mark & Grade'");
    expect(flow).toContain("label: 'Write Reports'");
    expect(flow).toContain("label: 'Get & Print Results'");
    expect(flow).toContain("filter((step) => step.key !== 'prepare')");
  });

  it('keeps optional details out of the teacher primary path', () => {
    expect(builder).toContain('<Fold title="Topics, payment notice and teacher for this class"');
    // What is set must be readable without opening the box.
    expect(builder).toContain('<Fold title="Topics and payment notice" note={printedNote(');
    expect(builder).toContain('Print bank details on this report');
    expect(builder).toContain('<Fold title="Name, photo and what is printed" open={detailsMissing}>');
    expect(learner).toContain('Before you publish: ');
    expect(builder).toContain('{selectedStudent ? <div id="pdf-print-target" aria-hidden="true"');
  });
});
