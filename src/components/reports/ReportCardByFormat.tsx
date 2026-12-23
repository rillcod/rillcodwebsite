import type { ComponentProps } from 'react';
import ModernReportCard from './ModernReportCard';
import PrintableReport from './PrintableReport';
import ReportCard from './ReportCard';
import { cardFormatLock, type CardFormatRow, type CardStyle, type CardTemplate } from '@/lib/reports/card-format';

/**
 * Every place that shows, prints or saves a report card goes through here, so a format the
 * admin has locked for the report's own term is followed everywhere, including in a batch
 * that mixes terms.
 */
export function ReportCardByFormat({ report, orgSettings, template, style, locks }: {
  report: any;
  orgSettings?: any;
  template: CardTemplate;
  style?: CardStyle;
  locks?: readonly CardFormatRow[] | null;
}) {
  const lock = cardFormatLock(locks, report);
  const chosen = lock?.template ?? template;
  if (chosen === 'standard') return <ReportCard report={report} orgSettings={orgSettings} />;
  if (chosen === 'printable') return <PrintableReport report={report} orgSettings={orgSettings} />;
  const templateId = lock?.style ?? style;
  const modern: ComponentProps<typeof ModernReportCard>['report'] = templateId ? { ...report, template_id: templateId } : report;
  return <ModernReportCard report={modern} orgSettings={orgSettings} />;
}
