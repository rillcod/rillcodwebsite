import type { AlignableCurriculumContent } from './school-calendar-alignment';

export async function exportCurriculumToPdf(input: {
  content: AlignableCurriculumContent;
  courseTitle?: string | null;
  programName?: string | null;
  schoolName?: string | null;
  version?: number;
  audienceIsLearner?: boolean;
}): Promise<void> {
  const { default: jsPDF } = await import('jspdf');
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const margin = 15;
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  let y = margin;

  const primaryRgb: [number, number, number] = [59, 111, 232];
  const bodyText: [number, number, number] = [17, 24, 39];
  const mutedText: [number, number, number] = [75, 85, 99];

  const addPageIfNeeded = (needed = 14) => {
    if (y + needed > pageHeight - margin) {
      doc.addPage();
      y = margin;
    }
  };

  const writeText = (
    value: string,
    size = 10,
    style: 'normal' | 'bold' = 'normal',
    color: [number, number, number] = bodyText,
  ) => {
    if (!value) return;
    addPageIfNeeded(size * 0.8);
    doc.setFont('helvetica', style);
    doc.setFontSize(size);
    doc.setTextColor(...color);
    const lines = doc.splitTextToSize(value, pageWidth - margin * 2);
    doc.text(lines, margin, y);
    y += lines.length * (size * 0.45) + 2.5;
  };

  const writeHeading = (value: string) => {
    addPageIfNeeded(16);
    doc.setFillColor(...primaryRgb);
    doc.rect(margin, y, pageWidth - margin * 2, 7.5, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.text(value.toUpperCase(), margin + 3, y + 5.2);
    y += 11;
  };

  const title = input.content.course_title || input.courseTitle || 'Course Curriculum';
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.setTextColor(...bodyText);
  doc.text('RILLCOD TECHNOLOGIES', margin, y);
  y += 6.5;
  doc.setFontSize(9);
  doc.setTextColor(...mutedText);
  doc.text('Official Multi-Term Course Curriculum & School Calendar Guide', margin, y);
  y += 6;
  doc.setDrawColor(...primaryRgb);
  doc.line(margin, y, pageWidth - margin, y);
  y += 8;

  writeText(title, 14, 'bold');
  if (input.programName) writeText(`Programme: ${input.programName}`, 9, 'normal', mutedText);
  if (input.schoolName) writeText(`School: ${input.schoolName}`, 9, 'normal', mutedText);
  writeText(
    `Edition v${input.version ?? 1} · Exported ${new Date().toLocaleDateString('en-GB')}`,
    9,
    'normal',
    mutedText,
  );
  y += 2;

  if (input.content.overview) {
    writeHeading('Course Overview');
    writeText(input.content.overview, 9.5);
  }

  if (input.content.learning_outcomes?.length) {
    writeHeading('Learning Outcomes');
    for (const outcome of input.content.learning_outcomes) {
      writeText(`• ${outcome}`, 9);
    }
  }

  for (const term of input.content.terms ?? []) {
    const yr = term.year ? `Year ${term.year} · ` : '';
    writeHeading(`${yr}Term ${term.term}${term.title ? `: ${term.title}` : ''}`);
    if (term.objectives?.length) {
      writeText('Term Learning Goals:', 9.5, 'bold');
      for (const obj of term.objectives) {
        writeText(`• ${obj}`, 9);
      }
    }
    for (const week of term.weeks ?? []) {
      addPageIfNeeded(18);
      writeText(
        `Week ${week.week} (${String(week.type || 'lesson').toUpperCase()}): ${week.topic}`,
        10,
        'bold',
      );
      if (week.subtopics?.length) {
        writeText(`Focus: ${week.subtopics.join(' · ')}`, 8.5, 'normal', mutedText);
      }
      if (week.lesson_plan?.objectives?.length) {
        writeText(`Objectives: ${week.lesson_plan.objectives.join('; ')}`, 8.5);
      }
      if (!input.audienceIsLearner && week.lesson_plan?.teacher_activities?.length) {
        writeText(
          `Teacher Steps: ${week.lesson_plan.teacher_activities.join(' → ')}`,
          8.5,
          'normal',
          mutedText,
        );
      }
      if (week.lesson_plan?.assignment?.title) {
        writeText(`Assignment: ${week.lesson_plan.assignment.title}`, 8.5);
      }
      if (week.lesson_plan?.project?.title) {
        writeText(`Project: ${week.lesson_plan.project.title}`, 8.5);
      }
    }
  }

  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  doc.save(`${slug || 'curriculum'}-full-guide.pdf`);
}
