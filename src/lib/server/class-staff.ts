import { NextResponse } from 'next/server';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getTeacherSchoolIds } from '@/lib/auth-utils';

/** Signed-in staff who may open this class: the same rule as its student list. */
type StaffAccess =
  | { error: NextResponse; admin?: never; caller?: never; cls?: never }
  | { error?: never; admin: any; caller: { id: string; role: string; school_id: string | null }; cls: any };

export async function requireClassStaff(classId: string): Promise<StaffAccess> {
  const fail = (error: string, status: number) => ({ error: NextResponse.json({ error }, { status }) });
  const { data: { user } } = await (await createServerClient()).auth.getUser();
  if (!user) return fail('Please sign in again.', 401);
  const admin = createAdminClient() as any;
  const [{ data: caller }, { data: cls }] = await Promise.all([
    admin.from('portal_users').select('id, role, school_id').eq('id', user.id).maybeSingle(),
    admin.from('classes').select('id, name, school_id, teacher_id').eq('id', classId).maybeSingle(),
  ]);
  if (!caller || !['admin', 'teacher', 'school'].includes(caller.role)) return fail('Staff access required.', 403);
  if (!cls) return fail('Class not found.', 404);
  const allowed = caller.role === 'admin'
    || (caller.role === 'school' && !!cls.school_id && cls.school_id === caller.school_id)
    || (caller.role === 'teacher' && (cls.teacher_id === caller.id
      || (!!cls.school_id && (await getTeacherSchoolIds(caller.id, caller.school_id ?? null)).includes(cls.school_id))));
  if (!allowed) return fail('This class is outside your access.', 403);
  return { admin, caller: caller as { id: string; role: string; school_id: string | null }, cls };
}

/** Class records share the workspace store; the class id in the key keeps each class apart. */
export const WORKSPACE_TABLE = 'finance_workspace_records';
export type ClassRecordKind = 'class_list_layout' | 'class_list_document' | 'class_intake_entry';
export const classRecordPrefix = (classId: string, kind: ClassRecordKind) => `class:${classId}:${kind}:`;

/** The new kinds arrive with a migration; until then the page says so instead of failing. */
export function workspaceError(message: string) {
  if (/does not exist|schema cache|kind_check/i.test(message)) {
    return NextResponse.json({ error: 'Saving is not switched on yet. You can still print.', code: 'NOT_MIGRATED' }, { status: 503 });
  }
  console.error('[class-workspace]', message);
  return NextResponse.json({ error: 'That could not be saved or loaded. Please try again.' }, { status: 500 });
}
