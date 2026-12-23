import { formatSchoolDisplayName } from './display-labels';
import type { SchoolPerformanceReportRow } from './types';

/** Professional sign-off for the school-facing report (no internal tooling language). */
export function buildOfficialClosingRemark(
  snapshot: SchoolPerformanceReportRow['snapshot'],
  narrative: SchoolPerformanceReportRow['narrative'],
): string {
  const term = snapshot.period?.termLabel || 'this term';
  const year = snapshot.period?.academicYear || '';
  const school = formatSchoolDisplayName(snapshot.school?.name, 'our partner school');
  // The achievement is a full sentence, so it stands on its own.
  const highlight = String(narrative.achievements[0] || '').trim().replace(/\.$/, '');

  return `This report documents ${school}'s ${term}${year ? ` (${year})` : ''} STEM delivery with Rillcod.${highlight ? ` ${highlight}.` : ''} We will continue structured support through the next module cycle and agree priorities with school leadership at the appropriate review point.`;
}
