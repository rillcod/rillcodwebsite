import { newCardCodes } from '@/lib/cards/codes';

type DbClient = {
  from: (table: string) => any;
};

export async function ensureStudentCardIssued(
  db: DbClient,
  args: {
    holderId: string;
    schoolId?: string | null;
    classId?: string | null;
    actorId?: string | null;
    metadata?: Record<string, unknown>;
  },
) {
  const { holderId, schoolId = null, classId = null, actorId = null, metadata = {} } = args;

  // Same duplicate rule as manual issuance: a revoked card doesn't block a new one.
  const { data: existing } = await db
    .from('identity_cards')
    .select('id, status')
    .eq('holder_type', 'student')
    .eq('holder_id', holderId)
    .not('status', 'eq', 'revoked')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (existing?.id) {
    return { id: existing.id, created: false };
  }

  const { card_number, verification_code } = await newCardCodes(db);

  const { data: created, error } = await db
    .from('identity_cards')
    .insert({
      holder_type: 'student',
      holder_id: holderId,
      school_id: schoolId,
      class_id: classId,
      card_number,
      verification_code,
      status: 'active',
      template_type: 'student',
      issued_at: new Date().toISOString(),
      created_by: actorId,
      updated_by: actorId,
      metadata,
    })
    .select('id')
    .single();

  if (error) throw error;

  await db.from('card_audit_logs').insert({
    card_id: created.id,
    actor_id: actorId,
    school_id: schoolId,
    action: 'auto_issue:registration',
    entity: 'identity_card',
    details: { source: metadata.source ?? 'registration' },
  });

  return { id: created.id, created: true };
}

