import { specialProgramsAdminClient } from '@/lib/special-programs/queries';
import { mapSpecialProgramRow } from '@/lib/special-programs/types';
import { placesTaken, waitingFor } from '@/lib/special-programs/places';
import { bookingsOf, ofChild } from '@/lib/special-programs/private-bookings';
import { lagosToday } from '@/lib/special-programs/small-group';
import { readTeachingLaunchStatus } from '@/lib/special-programs/teaching-launch-status';
import { buildTeachingReadiness } from '@/lib/special-programs/teaching-readiness';
import {
  loadLinkableSchoolClasses,
  loadOfferingClasses,
  pickPrimaryCohort,
} from '@/lib/special-programs/ensure-cohort-class';

export async function enrichPageForAdmin(page: ReturnType<typeof mapSpecialProgramRow> | null) {
  if (!page) return null;
  const sb = specialProgramsAdminClient();
  const { data: row } = await sb
    .from('special_program_pages')
    .select('academic_offering_id')
    .eq('id', page.id)
    .maybeSingle();
  const offeringId = row?.academic_offering_id ? String(row.academic_offering_id) : null;
  let schoolId: string | null = null;
  let finished = false;
  if (offeringId) {
    const { data: offering } = await sb
      .from('academic_offerings')
      .select('school_id, status')
      .eq('id', offeringId)
      .maybeSingle();
    finished = offering?.status === 'completed';
    schoolId = offering?.school_id ? String(offering.school_id) : null;
  }
  const teaching_launch = await readTeachingLaunchStatus(sb, offeringId);
  const offering_classes = offeringId ? await loadOfferingClasses(sb, offeringId) : [];
  const cohort_class = pickPrimaryCohort(offering_classes);
  const linkable_classes =
    schoolId && offeringId ? await loadLinkableSchoolClasses(sb, schoolId, offeringId) : [];
  const readiness = buildTeachingReadiness({
    programId: page.program_id,
    schoolId,
    isPublished: page.is_published,
    startsOn: page.starts_on,
    cohortClass: cohort_class,
  });
  const grouped = Boolean(page.content.group?.places);
  const [places_taken, asked, bookings] = await Promise.all([
    grouped ? placesTaken(sb, page) : null,
    grouped || page.content.private ? waitingFor(sb, page) : [],
    page.content.private ? bookingsOf(sb, page) : [],
  ]);
  // A child who has since booked is no longer waiting.
  const today = lagosToday();
  const waiting = asked.filter((w) => !ofChild(bookings, w).some((b) => b.booking.until >= today));
  const { data: links } = schoolId ? await sb.from('teacher_schools').select('teacher_id').eq('school_id', schoolId) : { data: [] };
  const linked = (links ?? []).map((l) => l.teacher_id).filter(Boolean);
  const { data: people } = linked.length
    ? await sb.from('portal_users').select('id, full_name').in('id', linked).eq('role', 'teacher').eq('is_active', true).eq('is_deleted', false).order('full_name')
    : { data: [] };
  const school_teachers = (people ?? []).map((p) => ({ id: String(p.id), name: String(p.full_name) }));
  return {
    ...page,
    bookings,
    school_teachers,
    places_taken,
    waiting,
    academic_offering_id: offeringId,
    school_id: schoolId,
    finished,
    teaching_launch,
    cohort_class,
    offering_classes,
    linkable_classes,
    teaching_readiness: {
      ready: readiness.ready,
      can_prepare: readiness.can_prepare,
      missing: readiness.missing,
      steps: readiness.steps,
    },
  };
}
