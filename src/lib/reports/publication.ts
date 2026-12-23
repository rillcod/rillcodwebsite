import crypto from 'crypto';

export { progressReportPublishIssues } from '@/lib/reports/publish-issues';

type ReportLike = Record<string, unknown>;

const PUBLISHED_REPORT_AUXILIARY_FIELDS = new Set([
  'show_payment_notice',
  'fee_status',
  'fee_amount',
  'fee_label',
]);

/**
 * A published result is a family-visible academic record. Content corrections
 * must be a deliberate two-step operation: unpublish in Publish & Share, then
 * edit the same row in Write. Finance display fields may still be maintained
 * without changing the academic result itself.
 */
export function publishedProgressReportEditIssue(
  report: ReportLike | null | undefined,
  changes: ReportLike,
): string | null {
  if (!report?.is_published) return null;

  const mutationFields = Object.keys(changes).filter((field) => ![
    'allow_backfill',
    'expected_updated_at',
  ].includes(field));
  const unpublishOnly = changes.is_published === false
    && mutationFields.every((field) => field === 'is_published');
  if (unpublishOnly) return null;

  const auxiliaryOnly = !('is_published' in changes)
    && mutationFields.length > 0
    && mutationFields.every((field) => PUBLISHED_REPORT_AUXILIARY_FIELDS.has(field));
  if (auxiliaryOnly) return null;

  const idempotentPublish = changes.is_published === true
    && mutationFields.every((field) => field === 'is_published');
  if (idempotentPublish) return null;

  return 'This report is published and locked. Unpublish it in Publish & Share before changing academic content.';
}

export async function generateProgressReportVerificationCode(admin: any): Promise<string> {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const code = `RPT-${crypto.randomBytes(9).toString('base64url').toUpperCase()}`;
    const { data } = await admin.from('student_progress_reports').select('id').eq('verification_code', code).maybeSingle();
    if (!data?.id) return code;
  }
  return `RPT-${crypto.randomUUID().replace(/-/g, '').toUpperCase()}`;
}
