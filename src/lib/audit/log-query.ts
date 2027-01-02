export type AuditLogType = 'audit' | 'activity';

export type ParsedLogQuery = {
  type: AuditLogType;
  userId: string | null;
  eventPatterns: string[];
  accessMethod: 'qr' | 'typed' | 'link' | null;
  resourceType: string | null;
  from: string | null;
  to: string | null;
  schoolId: string | null;
  /** Words typed in the search box, safe to put in a filter. */
  words: string | null;
};

export type ParsedLogQueryResult =
  | { ok: true; value: ParsedLogQuery }
  | { ok: false; error: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EVENT_PATTERN = /^[a-zA-Z0-9_.:*\-]{1,100}$/;
const RESOURCE_TYPE = /^[a-zA-Z0-9_.-]{1,64}$/;

/** A day picked on the screen is a whole day in Nigeria: it ends at midnight, not when it begins. */
function validDate(given: string | null, field: 'from' | 'to') {
  if (!given) return { ok: true as const, value: null };
  const value = /^\d{4}-\d{2}-\d{2}$/.test(given) ? `${given}T${field === 'from' ? '00:00:00.000' : '23:59:59.999'}+01:00` : given;
  if (Number.isNaN(new Date(value).getTime())) {
    return { ok: false as const, error: `${field} must be a valid date` };
  }
  return { ok: true as const, value };
}

/** Shared, injection-safe parser for the log list and CSV export routes. */
export function parseLogQuery(searchParams: URLSearchParams): ParsedLogQueryResult {
  const type: AuditLogType = searchParams.get('type') === 'audit' ? 'audit' : 'activity';
  const userId = searchParams.get('user_id')?.trim() || null;
  if (userId && !UUID.test(userId)) return { ok: false, error: 'user_id must be a valid id' };

  const rawPatterns = searchParams.get('event_type') || '';
  const eventPatterns = rawPatterns.split(',').map((value) => value.trim()).filter(Boolean);
  if (eventPatterns.length > 40 || eventPatterns.some((value) => !EVENT_PATTERN.test(value))) {
    return { ok: false, error: 'event_type contains an unsupported filter pattern' };
  }

  const accessMethodRaw = (searchParams.get('access_method') || '').trim().toLowerCase();
  const accessMethod = ['qr', 'typed', 'link'].includes(accessMethodRaw)
    ? accessMethodRaw as ParsedLogQuery['accessMethod']
    : null;
  if (accessMethodRaw && !accessMethod) {
    return { ok: false, error: 'access_method must be qr, typed, or link' };
  }

  const resourceTypeRaw = (searchParams.get('resource_type') || '').trim();
  if (resourceTypeRaw && !RESOURCE_TYPE.test(resourceTypeRaw)) {
    return { ok: false, error: 'resource_type contains unsupported characters' };
  }
  const resourceType = resourceTypeRaw || null;

  const from = validDate(searchParams.get('from'), 'from');
  if (!from.ok) return from;
  const to = validDate(searchParams.get('to'), 'to');
  if (!to.ok) return to;
  if (from.value && to.value && new Date(from.value) > new Date(to.value)) {
    return { ok: false, error: 'from cannot be later than to' };
  }

  const schoolId = searchParams.get('school_id')?.trim() || null;
  if (schoolId && !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(schoolId)) return { ok: false, error: 'school_id must be a valid id' };
  // Signs that mean something to the database are taken out. Letters of every language stay.
  const typed = (searchParams.get('q') ?? '').replace(/[^\p{L}\p{N}@.' -]+/gu, ' ').replace(/'/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  const words = typed.length > 1 ? typed : null;

  return {
    ok: true,
    value: { type, userId, eventPatterns, accessMethod, resourceType, from: from.value, to: to.value, schoolId, words },
  };
}

export function postgrestEventFilter(eventColumn: string, patterns: string[]) {
  return patterns.map((pattern) => {
    if (pattern.includes('*')) return `${eventColumn}.like.${pattern.replace(/\*/g, '%')}`;
    return `${eventColumn}.eq.${pattern}`;
  });
}
