import { NextRequest, NextResponse } from 'next/server';
import { generateTempPassword } from '@/lib/utils/password';
import { isTeacherIsolationOn } from '@/lib/server/teacher-scope';
import { isInAppEmail } from '@/lib/email/rillcod-transactional-email';
import { crmAuthErrorResponse, requireCrmStaff } from '@/lib/crm/auth';
import { upsertCrmPipeline } from '@/lib/crm/pipeline';
import {
  assertCrmContactAccess,
  getCallerSchoolIds,
  getIsolatedTeacherContactIds,
  normalizeCrmStage,
  schoolNameNeedlesForCaller,
  rowMatchesSchoolNames,
} from '@/lib/crm/scope';
import { mergeContactMetadata } from '@/lib/supabase/json';
import {
  classifyStudentSessionStatus,
  getSessionBoundary,
  shouldReplaceRosterRow,
} from '@/lib/academic/session-scope';
import { allRows, fetchAllSupabaseRows, fetchRowsByIds } from '@/lib/supabase/fetch-all-rows';
import { findBookContact, normalizeCrmPhone } from '@/lib/crm/contact-book';
import { findOrCreateParentPortal } from '@/lib/parents/provision';
import { findOrCreateStudentPortal } from '@/lib/students/provision';
import { findAuthUserIdByEmail } from '@/lib/auth/list-all-users';
import { contactMatchesStage, computeCrmStageCounts } from '@/lib/crm/ui';
import type { CrmPipelineStage } from '@/lib/crm/stages';
import { isPastFamily, loadFamilies } from '@/lib/crm/family-standing';

const EMPTY_ID = '00000000-0000-0000-0000-000000000000';

function buildStageCounts(contacts: { pipeline_stage?: string | null }[]) {
  const counts: Record<string, number> = { all: contacts.length };
  for (const c of contacts) {
    const s = c.pipeline_stage || 'prospect';
    counts[s] = (counts[s] || 0) + 1;
  }
  return counts;
}

// GET /api/crm/contacts?search=&role=all|parent|student|external|lead|everyone&stage=all|prospect|...&format=json|print|csv
export async function GET(req: NextRequest) {
  try {
    const { caller, db } = await requireCrmStaff();
    const { searchParams } = new URL(req.url);
    const search = searchParams.get('search') || '';
    const role = searchParams.get('role') || 'all';
    const stageParam = searchParams.get('stage') || 'all';
    const stageFilter: CrmPipelineStage | 'all' =
      stageParam === 'all' ? 'all' : normalizeCrmStage(stageParam);
    const format = searchParams.get('format') || 'json';
    const source = searchParams.get('source') || 'all';
    // Name, email, phone or school. Characters that mean something to the search are dropped.
    const words = search.replace(/[,()%*\\"]/g, ' ').trim();
    const digits = normalizeCrmPhone(words)?.slice(-10) ?? '';
    const finds = (columns: string[]) => [
      ...columns.map((c) => `${c}.ilike.%${words}%`),
      ...(digits.length >= 7 && /^[\d+\s-]+$/.test(words) ? [`${columns.includes('phone_number') ? 'phone_number' : 'phone'}.ilike.%${digits}%`] : []),
    ].join(',');

    const isPrimary = role === 'all' || role === 'parent' || role === 'student';
    const isEveryone = role === 'everyone';

    let q = db.from('portal_users')
      .select('id, full_name, email, phone, role, school_name, school_id, section_class, class_id, is_active, created_at, metadata')
      // A parent whose login was stopped is still a client.
      .or('is_active.eq.true,role.eq.parent')
      .not('is_deleted', 'is', true)
      .order('created_at', { ascending: false });

    if (isPrimary) {
      if (role === 'parent') q = q.eq('role', 'parent');
      else if (role === 'student') q = q.eq('role', 'student');
      else q = q.in('role', ['parent', 'student', 'school']);
      // A parent we can only email is still a contact. A learner needs a number.
      q = q.or('role.neq.student,phone.neq.""');
    } else if (!isEveryone && role !== 'external' && role !== 'lead') {
      q = q.eq('role', role);
    }

    if (words) q = q.or(finds(['full_name', 'email', 'phone', 'school_name']));

    if (caller.role === 'teacher') {
      const isolated = await isTeacherIsolationOn(db);
      if (isolated) {
        const idSet = await getIsolatedTeacherContactIds(db, caller.id);
        q = q.in('id', idSet.size ? Array.from(idSet) : [EMPTY_ID]);
      } else {
        const schoolIds = await getCallerSchoolIds(db, caller);
        const ids = schoolIds === 'all' ? null : schoolIds;
        q = q.in('school_id', ids?.length ? ids : [EMPTY_ID]);
      }
    }

    // Skip portal query when only leads/externals requested
    const skipPortal = role === 'external' || role === 'lead';
    const { data: portalUsers } = skipPortal ? { data: [] as any[] } : await allRows<any>(q.order('id'));

    const ids = (portalUsers || []).map((u: any) => u.id);
    const stageMap: Record<string, string> = {};
    const rosterByStudent = new Map<string, any>();
    const sessionBoundary = getSessionBoundary();
    let canonicalTermId: string | null = null;
    if (ids.length > 0) {
      const studentIds = (portalUsers || []).filter((u: any) => u.role === 'student').map((u: any) => u.id);
      const [{ data: pipes }, termRes, rosterRes] = await Promise.all([
        fetchRowsByIds<any>(ids, (batch) => db.from('crm_pipeline').select('contact_id, stage').in('contact_id', batch)),
        studentIds.length > 0
          ? db
              .from('academic_terms')
              .select('id')
              .eq('term_label', sessionBoundary.termLabel)
              .eq('academic_year', sessionBoundary.periodLabel)
              .maybeSingle()
          : Promise.resolve({ data: null }),
        studentIds.length > 0
          ? fetchAllSupabaseRows<any>((from, to) =>
              (db as any)
                .from('class_term_rosters')
                .select('student_id, class_id, status, term_id, started_at, ended_at, reinstated_at')
                .range(from, to),
            )
          : Promise.resolve({ data: [] }),
      ]);
      ((pipes || []) as any[]).forEach((p: any) => { stageMap[p.contact_id] = p.stage; });
      canonicalTermId = (termRes.data as { id?: string } | null)?.id ?? null;
      const classByStudent = new Map<string, string | null>(((portalUsers || []) as any[]).map((u: any) => [u.id, u.class_id]));
      for (const r of (rosterRes.data ?? []) as any[]) {
        if (!r?.student_id || !classByStudent.has(r.student_id)) continue;
        const existing = rosterByStudent.get(r.student_id);
        const liveCid = classByStudent.get(r.student_id);
        if (shouldReplaceRosterRow(existing, r, liveCid)) {
          rosterByStudent.set(r.student_id, r);
        }
      }
    }

    let contacts: any[] = (portalUsers || []).map((u: any) => {
      const ar = u.role === 'student' ? (rosterByStudent.get(u.id) ?? null) : null;
      const session_status = u.role === 'student'
        ? classifyStudentSessionStatus(
            { is_active: u.is_active, created_at: u.created_at ?? null, metadata: u.metadata ?? null },
            ar
              ? { status: ar.status, term_id: ar.term_id ?? null, started_at: ar.reinstated_at ?? ar.started_at ?? null }
              : null,
            { canonicalTermId, boundary: sessionBoundary },
          )
        : undefined;
      return {
        ...u,
        ...(session_status ? { session_status } : {}),
        pipeline_stage: normalizeCrmStage(stageMap[u.id]),
        _type: 'portal',
      };
    });

    const isSystemEmail = (e?: string | null) => {
      const x = (e || '').trim().toLowerCase();
      // isInAppEmail excludes support@rillcod.com, which is a real inbox and
      // should not be filtered out of the contact book as a system address.
      return isInAppEmail(x) || x.endsWith('@noemail.local');
    };
    // An in-app address is not somewhere to write to, but the person may have a number.
    contacts = contacts
      .map((c: any) => (isSystemEmail(c.email) ? { ...c, email: null } : c))
      .filter((c: any) => c.email || c.phone || c.role === 'parent' || isEveryone);

    const parentContacts = contacts.filter((c) => c.role === 'parent' && c.email);
    if (parentContacts.length > 0) {
      const parentEmails = parentContacts.map((c: any) => c.email as string);
      let studentQ = db
        .from('students')
        .select('parent_email, school_name, school_id, full_name')
        .in('parent_email', parentEmails);
      if (caller.role === 'teacher') {
        const schoolIds = await getCallerSchoolIds(db, caller);
        const ids = schoolIds === 'all' ? null : schoolIds;
        studentQ = studentQ.in('school_id', ids?.length ? ids : [EMPTY_ID]);
      }
      const { data: studentRows } = await allRows(studentQ);

      const schoolByEmail: Record<string, { school_name: string; school_id: string }> = {};
      const childCountByEmail: Record<string, number> = {};
      (studentRows || []).forEach((s: any) => {
        const e = s.parent_email;
        if (!e) return;
        childCountByEmail[e] = (childCountByEmail[e] || 0) + 1;
        if (!schoolByEmail[e] && s.school_name) {
          schoolByEmail[e] = { school_name: s.school_name, school_id: s.school_id };
        }
      });

      contacts = contacts.map((c: any) => {
        if (c.role !== 'parent' || !c.email) return c;
        const schoolFill = !c.school_name && schoolByEmail[c.email] ? schoolByEmail[c.email] : {};
        return { ...c, ...schoolFill, children_count: childCountByEmail[c.email] || 0 };
      });
    }

    let external: any[] = [];
    if (caller.role === 'admin' && (role === 'all' || role === 'external')) {
      let waQ = db.from('whatsapp_conversations')
        .select('id, contact_name, phone_number, last_message_at')
        .is('portal_user_id', null)
        .not('phone_number', 'is', null)
        .order('last_message_at', { ascending: false });
      if (words) waQ = waQ.or(finds(['contact_name', 'phone_number']));
      const { data: waContacts } = await allRows<any>(waQ);
      const known = new Set(contacts.map((c: any) => normalizeCrmPhone(c.phone)).filter(Boolean));
      external = ((waContacts || []) as any[]).filter((c: any) => !known.has(normalizeCrmPhone(c.phone_number))).map((c: any) => ({
        id: c.id,
        full_name: c.contact_name || c.phone_number,
        phone: c.phone_number,
        role: 'external',
        source: 'whatsapp',
        last_message_at: c.last_message_at,
        _type: 'external',
      }));
    }

    let bookLeads: any[] = [];
    if (role === 'all' || role === 'lead' || role === 'external') {
      let bookQ = db
        .from('customer_contact_book')
        .select('id, user_id, full_name, email, phone, role, school_name, class_name, source, confirmed_at, created_at, metadata')
        .order('confirmed_at', { ascending: false });
      if (source !== 'all') bookQ = bookQ.eq('source', source);
      if (words) bookQ = bookQ.or(finds(['full_name', 'email', 'phone', 'school_name', 'class_name'])) as any;

      const { data: rawBookRows } = await allRows<any>(bookQ);
      let bookRows = rawBookRows || [];

      const needles = await schoolNameNeedlesForCaller(db, caller);
      if (needles === 'none') bookRows = [];
      else if (needles !== 'all') {
        bookRows = bookRows.filter((b: any) => rowMatchesSchoolNames(b, needles));
      }

      const bookIds = bookRows.map((b: any) => b.id);
      const bookStage: Record<string, string> = {};
      if (bookIds.length) {
        const { data: pipes } = await fetchRowsByIds<any>(bookIds, (batch) => db.from('crm_pipeline').select('contact_id, stage').in('contact_id', batch));
        ((pipes || []) as any[]).forEach((p: any) => { bookStage[p.contact_id] = p.stage; });
      }
      const portalEmails = new Set(
        contacts.map((c: any) => String(c.email || '').trim().toLowerCase()).filter(Boolean),
      );
      const portalPhones = new Set(contacts.map((c: any) => normalizeCrmPhone(c.phone)).filter(Boolean));
      const portalIds = new Set(contacts.map((c: any) => c.id));
      bookLeads = bookRows
        .filter((b: any) => {
          // One person, one line: joined by account, then number, then email.
          if (b.user_id && portalIds.has(b.user_id)) return false;
          if (b.phone && portalPhones.has(normalizeCrmPhone(b.phone))) return false;
          const e = String(b.email || '').trim().toLowerCase();
          return !e || !portalEmails.has(e);
        })
        .map((b: any) => ({
          id: b.id,
          full_name: b.full_name,
          email: b.email,
          phone: b.phone,
          role: 'lead',
          school_name: b.school_name,
          section_class: b.class_name,
          source: b.source || 'contact_book',
          book_role: b.role,
          pipeline_stage: normalizeCrmStage(bookStage[b.id]),
          created_at: b.confirmed_at || b.created_at,
          metadata: b.metadata,
          _type: 'book',
          children_count: Array.isArray(b.metadata?.children) ? b.metadata.children.length : 0,
        }));
    }

    // Where somebody came from is only kept for people without an account.
    // Past families are worked out from the registers, so a child who comes back moves the family back.
    const familyOf = await loadFamilies(db);
    const withFamily = (c: any) => {
      if (!['parent', 'lead', 'external'].includes(c.role)) return c;
      const family = familyOf({ id: c.id, email: c.email, phone: c.phone, metadata: c.metadata });
      if (!family.length) return c;
      const past = isPastFamily(family);
      const here = family.some((child) => child.left === false);
      return {
        ...c, family, past_family: past,
        pipeline_stage: past ? 'churned' : here && c.pipeline_stage === 'churned' ? 'won' : c.pipeline_stage,
        school_name: c.school_name || family.find((child) => child.school)?.school || c.school_name,
        children_count: Math.max(c.children_count ?? 0, family.length),
      };
    };
    const allContacts = (source === 'all' ? [...contacts, ...bookLeads, ...external] : bookLeads).map(withFamily);
    const stage_counts = buildStageCounts(allContacts);
    const exportContacts =
      stageFilter === 'all'
        ? allContacts
        : allContacts.filter(c => contactMatchesStage(c.pipeline_stage, stageFilter));

    if (format === 'csv') {
      const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const header = ['#', 'Name', 'Email', 'Phone', 'Role', 'School', 'Class', 'Pipeline'];
      const rows = exportContacts.map((c, i) => [
        i + 1, c.full_name, c.email || '', c.phone || c.phone_number || '',
        c.role, c.school_name || '', c.section_class || '', c.pipeline_stage || 'prospect',
      ].map(esc).join(','));
      const csv = '﻿' + [header.join(','), ...rows].join('\n');
      return new NextResponse(csv, {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="crm-contacts-${new Date().toISOString().slice(0, 10)}.csv"`,
        },
      });
    }

    if (format === 'print') {
      const date = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' });
      const rowsHtml = exportContacts.map((c, i) => `
        <tr>
          <td>${i + 1}</td>
          <td><strong>${c.full_name ?? '—'}</strong></td>
          <td>${c.email ?? '—'}</td>
          <td>${c.phone || c.phone_number || '—'}</td>
          <td>${c.role ?? '—'}</td>
          <td>${c.school_name ?? '—'}</td>
          <td>${c.section_class ?? '—'}</td>
          <td>${c.pipeline_stage ?? 'prospect'}</td>
        </tr>`).join('');
      const html = `<!DOCTYPE html><html><head><meta charset="utf-8">
<title>CRM Directory — Rillcod Technologies</title>
<style>
  body{font-family:Arial,sans-serif;font-size:11px;margin:20px;color:#111}
  h1{font-size:18px;margin-bottom:2px}.sub{font-size:11px;color:#666;margin-bottom:16px}
  table{width:100%;border-collapse:collapse;page-break-inside:auto}
  th{background:#09090b;color:#f5a623;font-size:9px;text-transform:uppercase;letter-spacing:.08em;padding:6px 8px;text-align:left}
  td{padding:5px 8px;border-bottom:1px solid #eee;vertical-align:top}
  tr:nth-child(even) td{background:#fafafa}
  .footer{margin-top:20px;font-size:9px;color:#999;border-top:1px solid #eee;padding-top:8px}
  @media print{@page{size:A4 landscape;margin:15mm}}
</style></head><body>
<h1>Rillcod Technologies — CRM Contact Directory</h1>
<p class="sub">Generated: ${date} · ${exportContacts.length} contacts</p>
<table><thead><tr>
  <th>#</th><th>Name</th><th>Email</th><th>Phone</th><th>Role</th><th>School</th><th>Class</th><th>Pipeline</th>
</tr></thead><tbody>${rowsHtml}</tbody></table>
<div class="footer">Rillcod Technologies · Confidential</div>
<script>window.onload=()=>window.print()</script>
</body></html>`;
      return new NextResponse(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    }

    return NextResponse.json({
      contacts: exportContacts,
      stage_counts,
      stats: computeCrmStageCounts(allContacts),
    });
  } catch (e: any) {
    return crmAuthErrorResponse(e);
  }
}

// POST /api/crm/contacts — create a manual contact (portal_users row)
export async function POST(req: NextRequest) {
  try {
    const { caller, db } = await requireCrmStaff();
    const body = await req.json();
    const { full_name, email, phone, role: contactRole = 'parent', school_name, school_id, class_name, tags, notes } = body;

    if (!full_name?.trim()) {
      return NextResponse.json({ error: 'full_name is required' }, { status: 400 });
    }

    const allowedCrmRoles = new Set(['parent', 'teacher', 'school', 'student', 'external']);
    if (!allowedCrmRoles.has(String(contactRole))) {
      return NextResponse.json({
        error: `CRM cannot create role "${contactRole}". Allowed: parent, teacher, school, student, external.`,
        code: 'INVALID_ROLE',
      }, { status: 400 });
    }

    if (email) {
      const { data: existing } = await db
        .from('portal_users')
        .select('id, email')
        .eq('email', email.trim().toLowerCase())
        .maybeSingle();
      if (existing) {
        return NextResponse.json({ error: 'A contact with this email already exists', existing_id: existing.id }, { status: 409 });
      }
    }

    let authId: string | null = null;
    const effectiveSchoolId = school_id || caller.school_id || null;
    const effectiveClassId = body.class_id || null;
    const { preparePortalStructure } = await import('@/lib/portal/ensure-structure');

    let schoolName = school_name?.trim() || null;
    if (effectiveSchoolId && !schoolName) {
      const { data: sch } = await db.from('schools').select('name').eq('id', effectiveSchoolId).maybeSingle();
      schoolName = sch?.name ?? null;
    }

    // CRM portal roles must resolve school (+ auto class for students) before activation.
    const placed = await preparePortalStructure(db as any, {
      role: contactRole,
      schoolId: effectiveSchoolId,
      schoolName,
      classId: effectiveClassId,
      classHints: [class_name],
      wantActive: true,
      autoCreateClass: contactRole === 'student',
    });

    if (email && ['parent', 'teacher', 'school', 'student'].includes(contactRole) && !placed.isActive) {
      return NextResponse.json({
        error: placed.error || 'Assign a school (and class for students) before creating this contact.',
      }, { status: 400 });
    }

    const normalizedEmail = email ? email.trim().toLowerCase() : null;
    // Parent and student portals go through the shared provision kernels so a
    // CRM-created account gets the same email dedupe, auth-race recovery and
    // credential archiving as every other entry path. This route used to mint a
    // temp password that was never stored or delivered anywhere, leaving the
    // account permanently unreachable — the kernel archives it to the vault so
    // "resend login" works.
    const usesProvisionKernel = contactRole === 'parent' || contactRole === 'student';
    let provisionedViaKernel = false;

    if (normalizedEmail && usesProvisionKernel) {
      const shared = {
        email: normalizedEmail,
        fullName: full_name.trim(),
        phone: phone?.trim() || null,
        schoolId: placed.schoolId,
        schoolName: placed.schoolName || schoolName,
        passwordPolicy: 'set' as const,
        preserveExistingProfile: false,
        batchLabel: 'CRM Contact',
      };

      if (contactRole === 'parent') {
        const provisioned = await findOrCreateParentPortal(db as any, shared);
        if (!provisioned.ok) {
          return NextResponse.json({ error: provisioned.error }, { status: provisioned.status ?? 500 });
        }
        authId = provisioned.parentId ?? null;
      } else {
        const provisioned = await findOrCreateStudentPortal(db as any, {
          ...shared,
          // Reuse the class already resolved above so the kernel does not
          // auto-create a second one for the same student.
          classId: placed.classId,
          sectionClass: class_name?.trim() || placed.className || null,
        });
        if (!provisioned.ok) {
          return NextResponse.json({ error: provisioned.error }, { status: provisioned.status ?? 500 });
        }
        authId = provisioned.studentId ?? null;
      }
      provisionedViaKernel = true;
    } else if (normalizedEmail) {
      // teacher / school / external have no provision kernel yet. Keep the direct
      // path but recover from the auth "already exists" race the same way.
      const tempPw = generateTempPassword();
      const { data: authUser, error: authErr } = await db.auth.admin.createUser({
        email: normalizedEmail,
        password: tempPw,
        email_confirm: true,
        user_metadata: {
          full_name: full_name.trim(),
          ...placed.authMetadata,
        },
      });
      if (authErr) {
        const recovered = await findAuthUserIdByEmail(db as any, normalizedEmail).catch(() => null);
        if (!recovered) return NextResponse.json({ error: authErr.message }, { status: 500 });
        authId = recovered;
      } else {
        authId = authUser.user?.id ?? null;
      }
    }

    // Without an email there is no login to make: this is a contact, kept with the rest.
    if (!authId) {
      const known = await findBookContact(db, { phone });
      if (known) return NextResponse.json({ error: 'This phone number is already in your contacts.', existing_id: known.id }, { status: 409 });
      const stamp = new Date().toISOString();
      const { data: row, error: rowErr } = await db.from('customer_contact_book').insert({
        full_name: full_name.trim(), email: null, phone: normalizeCrmPhone(phone), role: contactRole,
        school_name: placed.schoolName || schoolName, class_name: class_name?.trim() || null,
        source: 'manual', last_channel: 'manual', confirmed_at: stamp, updated_at: stamp,
        metadata: { tags: tags || [], notes: notes || '', created_by: caller.id },
      }).select().single();
      if (rowErr) return NextResponse.json({ error: rowErr.message }, { status: 500 });
      return NextResponse.json({ contact: { ...row, role: 'lead', section_class: row.class_name, _type: 'book' } }, { status: 201 });
    }

    const now = new Date().toISOString();
    const contactId = authId;

    const { data: contact, error: insertErr } = await db.from('portal_users').upsert({
      id: contactId,
      full_name: full_name.trim(),
      email: normalizedEmail,
      phone: phone?.trim() || null,
      role: contactRole,
      school_name: placed.schoolName || schoolName,
      school_id: placed.schoolId,
      class_id: placed.classId,
      section_class: class_name?.trim() || placed.className || null,
      is_active: placed.isActive,
      metadata: { tags: tags || [], notes: notes || '', created_by: caller.id, source: 'manual_crm' },
      // The kernel already stamped created_at when it inserted the portal row;
      // re-sending it here would reset the account's age on every CRM save.
      ...(provisionedViaKernel ? {} : { created_at: now }),
      updated_at: now,
    }).select().single();

    if (insertErr) return NextResponse.json({ error: insertErr.message }, { status: 500 });
    return NextResponse.json({ contact }, { status: 201 });
  } catch (e: any) {
    return crmAuthErrorResponse(e);
  }
}

// PUT /api/crm/contacts — update contact details (portal or book)
export async function PUT(req: NextRequest) {
  try {
    const { caller, db } = await requireCrmStaff();
    const body = await req.json();
    const { id, full_name, email, phone, school_name, grade, tags, notes } = body;
    if (!id) return NextResponse.json({ error: 'id is required' }, { status: 400 });

    const access = await assertCrmContactAccess(db, caller, id);
    if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status });

    if (access.kind === 'book') {
      const { data, error } = await db.from('customer_contact_book').update({
        ...(full_name !== undefined && { full_name: full_name.trim() }),
        ...(email !== undefined && { email: email?.trim().toLowerCase() || null }),
        ...(phone !== undefined && { phone: phone?.trim() || null }),
        ...(school_name !== undefined && { school_name: school_name?.trim() || null }),
        ...(grade !== undefined && { class_name: grade?.trim() || null }),
        ...((tags !== undefined || notes !== undefined) && { metadata: mergeContactMetadata(access.row.metadata, { tags, notes }) }),
        updated_at: new Date().toISOString(),
      }).eq('id', id).select().single();
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      return NextResponse.json({ contact: data });
    }

    if (access.kind !== 'portal') {
      return NextResponse.json({ error: 'Cannot edit this contact type here' }, { status: 400 });
    }

    // The email is also how this person signs in; changing it here alone would lock them out.
    if (email !== undefined) {
      const { data: now } = await db.from('portal_users').select('email').eq('id', id).maybeSingle();
      const typed = email?.trim().toLowerCase() || null;
      const saved = now?.email?.trim().toLowerCase() || null;
      if (typed !== saved && !(typed === null && isInAppEmail(saved || ''))) {
        return NextResponse.json({ error: 'This email is also their login. Change it on their Accounts page, so both change together.' }, { status: 409 });
      }
    }

    let metadataUpdate = undefined as ReturnType<typeof mergeContactMetadata> | undefined;
    if (tags !== undefined || notes !== undefined) {
      const { data: existing } = await db.from('portal_users').select('metadata').eq('id', id).single();
      metadataUpdate = mergeContactMetadata((existing as any)?.metadata, { tags, notes });
    }

    const { data, error } = await (db as any).from('portal_users').update({
      ...(full_name !== undefined && { full_name: full_name.trim() }),
      ...(phone !== undefined && { phone: phone?.trim() || null }),
      ...(school_name !== undefined && { school_name: school_name?.trim() || null }),
      ...(grade !== undefined && { grade: grade?.trim() || null }),
      ...(metadataUpdate !== undefined && { metadata: metadataUpdate }),
      updated_at: new Date().toISOString(),
    }).eq('id', id).select().single();

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ contact: data });
  } catch (e: any) {
    return crmAuthErrorResponse(e);
  }
}

// PATCH /api/crm/contacts — update pipeline stage
export async function PATCH(req: NextRequest) {
  try {
    const { caller, db } = await requireCrmStaff();
    const body = await req.json();
    const { contact_id, contact_type, contact_name, stage, pipeline_notes } = body;

    // The family asked us to stop writing, or to start again.
    if (contact_id && typeof body.quiet === 'boolean') {
      const who = await assertCrmContactAccess(db, caller, contact_id);
      if (!who.ok) return NextResponse.json({ error: who.error }, { status: who.status });
      if (who.kind === 'whatsapp') return NextResponse.json({ error: 'Save this person in Contacts first.' }, { status: 400 });
      const { error } = await (db as any).from(who.kind === 'book' ? 'customer_contact_book' : 'portal_users')
        .update({ metadata: { ...((who.row.metadata as object) ?? {}), quiet: body.quiet, quiet_at: new Date().toISOString() } }).eq('id', contact_id);
      if (error) return NextResponse.json({ error: 'That was not saved. Please try again.' }, { status: 500 });
      return NextResponse.json({ success: true, quiet: body.quiet });
    }

    if (!contact_id || !stage) {
      return NextResponse.json({ error: 'contact_id and stage are required' }, { status: 400 });
    }

    const access = await assertCrmContactAccess(db, caller, contact_id);
    if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status });

    const next = await upsertCrmPipeline(db, {
      contactId: contact_id,
      contactName: contact_name || access.row.full_name || access.row.contact_name || 'Contact',
      contactType: contact_type || (access.kind === 'book' ? 'form_lead' : access.kind === 'whatsapp' ? 'external' : 'portal_user'),
      stage,
      promoteOnly: false,
      pipelineNotes: pipeline_notes ?? null,
      updatedBy: caller.id,
      updatedByName: caller.full_name ?? null,
    });

    return NextResponse.json({ success: true, stage: next });
  } catch (e: any) {
    return crmAuthErrorResponse(e);
  }
}
