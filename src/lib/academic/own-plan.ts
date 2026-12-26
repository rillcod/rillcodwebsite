import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isId = (value: unknown): value is string => typeof value === 'string' && ID.test(value);

/** A class plan, for an administrator or that class's own teacher. Everyone else gets the reason. */
export async function ownPlan(planId: string, columns = 'id, class_id, status'): Promise<{ problem: { error: string; status: number } } | { problem?: undefined; db: any; me: { id: string; role: string }; plan: any }> {
  if (!isId(planId)) return { problem: { error: 'Choose a class first.', status: 400 } };
  const { data: { user } } = await (await createClient()).auth.getUser();
  if (!user) return { problem: { error: 'Please sign in.', status: 401 } };
  const db = createAdminClient() as any;
  const [{ data: me }, { data: plan }] = await Promise.all([
    db.from('portal_users').select('id, role, is_active, is_deleted').eq('id', user.id).maybeSingle(),
    db.from('lesson_plans').select(`${columns}, classes!lesson_plans_class_id_fkey(teacher_id)`).eq('id', planId).maybeSingle(),
  ]);
  const allowed = me?.is_active && !me.is_deleted && plan?.class_id && (me.role === 'admin' || (me.role === 'teacher' && plan.classes?.teacher_id === me.id));
  return allowed ? { db, me, plan } : { problem: { error: 'Only the class teacher can open this.', status: 403 } };
}
