import { NextRequest, NextResponse } from 'next/server';
import { requireBillingDocsCaller } from '@/lib/billing/docs-auth';
import { getCallerSchoolIds } from '@/lib/auth/school-scope';
import {
  loadAttendanceRosterData,
  loadBillingDocsBootstrap,
  loadCollectionDirectoryData,
  loadLinkedSchoolInvoice,
  loadPaymentRegisterData,
  loadSchoolInvoiceContext,
} from '@/lib/billing/docs-data';

/**
 * GET /api/billing/docs/data
 * Billing document source data (service-role reads).
 * - Admin: unrestricted across all partner schools.
 * - Teacher / School partner: strictly scoped to their assigned school(s).
 *
 * ?bootstrap=1 — schools (with quota), bank accounts, overdue school invoices (admin only)
 * ?mode=register&schoolId= — students + invoices + receipts
 * ?mode=attendance&schoolId=&dateFrom=&dateTo=
 * ?mode=linked&schoolId=&academicYear=&termNumber=
 * ?mode=school-context&schoolId=&academicYear=&termNumber= — count + linked + pricing
 * ?mode=collection_directory&schoolId=&academicYear=&termNumber= — active + old-term + alumni
 */
export async function GET(req: NextRequest) {
  const caller = await requireBillingDocsCaller();
  if (!caller) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const scope = await getCallerSchoolIds(caller);
  const { searchParams } = new URL(req.url);
  try {
    if (searchParams.get('bootstrap') === '1') {
      const data = await loadBillingDocsBootstrap();
      if (!scope.unrestricted) {
        const allowed = new Set(scope.schoolIds);
        return NextResponse.json({
          data: {
            schools: data.schools.filter((s) => allowed.has(s.id)),
            bankAccounts: data.bankAccounts,
            overdueSchools: [],
          },
        });
      }
      return NextResponse.json({ data });
    }

    const mode = searchParams.get('mode');
    const schoolId = searchParams.get('schoolId');
    if (!mode || !schoolId) {
      return NextResponse.json({ error: 'mode and schoolId are required' }, { status: 400 });
    }

    if (!scope.unrestricted && !scope.schoolIds.includes(schoolId)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    if (mode === 'register') {
      const includeHistorical = searchParams.get('includeHistorical') === '1' || searchParams.get('includeHistorical') === 'true';
      const academicYear = searchParams.get('academicYear');
      const termNumber = searchParams.get('termNumber');
      const classId = searchParams.get('classId');
      const data = await loadPaymentRegisterData(schoolId, {
        includeHistorical,
        academicYear,
        termNumber,
        classId,
      });
      return NextResponse.json({ data });
    }

    if (mode === 'attendance') {
      const dateFrom = searchParams.get('dateFrom');
      const dateTo = searchParams.get('dateTo');
      if (!dateFrom || !dateTo) {
        return NextResponse.json({ error: 'dateFrom and dateTo are required' }, { status: 400 });
      }
      const students = await loadAttendanceRosterData(schoolId, dateFrom, dateTo);
      return NextResponse.json({ data: { students } });
    }

    if (mode === 'linked') {
      const academicYear = searchParams.get('academicYear');
      const termNumber = searchParams.get('termNumber');
      if (!academicYear || !termNumber) {
        return NextResponse.json({ error: 'academicYear and termNumber are required' }, { status: 400 });
      }
      const invoice = await loadLinkedSchoolInvoice(schoolId, academicYear, termNumber);
      return NextResponse.json({ data: { invoice } });
    }

    if (mode === 'school-context') {
      const academicYear = searchParams.get('academicYear');
      const termNumber = searchParams.get('termNumber');
      const data = await loadSchoolInvoiceContext(schoolId, academicYear, termNumber);
      return NextResponse.json({ data });
    }

    if (mode === 'collection_directory') {
      const academicYear = searchParams.get('academicYear');
      const termNumber = searchParams.get('termNumber');
      const data = await loadCollectionDirectoryData(schoolId, academicYear, termNumber);
      return NextResponse.json({ data });
    }

    return NextResponse.json({ error: 'Unknown mode' }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Failed to load billing docs data' }, { status: 500 });
  }
}
