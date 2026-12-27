import { askOffice } from '@/lib/programmes/own-learner';
import { schoolCalendarDate } from '@/lib/timetable/sessions-from-slots';

/** Tell the office once when a programme's last day has passed and nobody has finished it. */
export async function remindToFinish(db: any, today = schoolCalendarDate(new Date())): Promise<number> {
  const { data, error } = await db.from('academic_offerings').select('id, title, ends_on')
    .not('special_program_page_id', 'is', null).eq('status', 'active').lt('ends_on', today);
  if (error) throw new Error(error.message);
  for (const row of data ?? []) {
    await askOffice(db, {
      key: `finish-programme:${row.id}:${row.ends_on}`, title: `${row.title} has ended`, url: '/dashboard/special-programs',
      message: `Its last day has passed but its classes are still open. Add any results, then press Finish programme.`,
    });
  }
  return data?.length ?? 0;
}
