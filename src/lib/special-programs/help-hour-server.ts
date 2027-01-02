import { brandContact } from '@/config/brand';
import { loadOfficeAutomationControls } from '@/lib/communication/automation-controls';
import { goesNow } from '@/lib/communication/message-timing';
import { deliverNotificationsOnce } from '@/lib/notifications/deliver-once';
import { learnerClassIds } from '@/lib/programmes/places';
import { sendPushNotification } from '@/lib/push';
import { lagosToday } from '@/lib/special-programs/small-group';
import { HELP_WHERE, helpIsNow, readHelp, sayHelp, type HelpHour } from './help-hour';

type Page = { id: string; title: string; starts_on: string | null; ends_on: string | null; academic_offering_id: string | null; content: any };
/** Only while the course runs. Private lessons have no last day of their own. */
const running = (page: Page, today: string) => (!page.starts_on || page.starts_on <= today) && (!page.ends_on || page.ends_on >= today || !!page.content?.private);

async function pagesWithHelp(db: any, today: string): Promise<Array<Page & { help: Required<HelpHour> }>> {
  const { data, error } = await db.from('special_program_pages').select('id, title, starts_on, ends_on, academic_offering_id, content').not('content->group->help', 'is', null).not('academic_offering_id', 'is', null).limit(200);
  if (error) throw new Error(`help hours: ${error.message}`);
  return (data ?? []).flatMap((page: Page) => { const help = readHelp(page.content?.group?.help); return help && running(page, today) ? [{ ...page, help }] : []; });
}

/** Tells the learners of an online class that their help hour is starting. In the app only, once for each date. */
export async function remindHelpHours(db: any, now = new Date()): Promise<number> {
  const today = lagosToday(now);
  const due = (await pagesWithHelp(db, today)).filter((page) => helpIsNow(page.help, now));
  if (!due.length) return 0;
  const controls = await loadOfficeAutomationControls(db);
  if (!controls.automatic_messages_enabled || !controls.help_hour_enabled || !(await goesNow(db, 'help_hour', controls.timings.help_hour, now))) return 0;
  let told = 0;
  for (const page of due) {
    const { data: rooms, error } = await db.from('classes').select('id').eq('academic_offering_id', page.academic_offering_id).eq('status', 'active');
    if (error) throw new Error(error.message);
    if (!rooms?.length) continue;
    const { data: lines, error: linesError } = await db.from('class_term_rosters').select('student_id').in('class_id', rooms.map((r: any) => r.id)).eq('status', 'active').limit(1000);
    if (linesError) throw new Error(linesError.message);
    const learners = [...new Set((lines ?? []).map((l: any) => l.student_id).filter(Boolean))] as string[];
    const message = `Ask your teacher anything about ${page.title} now, ${HELP_WHERE[page.help.where]}.`;
    const sent = await deliverNotificationsOnce(db, learners.map((id) => ({ user_id: id, title: 'Your help hour is starting', message, type: 'info', is_read: false, action_url: page.help.where === 'app' ? '/dashboard/inbox' : '/dashboard/feedback' })),
      { sourceType: 'help_hour', sourceId: page.id, version: today }, { replaceUnread: true });
    if (sent.error) throw new Error(sent.error);
    told += sent.created;
    for (const id of sent.createdUserIds) await sendPushNotification(id, { title: 'Your help hour is starting', body: message, url: '/dashboard/feedback' }).catch(() => {});
  }
  return told;
}

export type FamilyHelp = { title: string; when: string; where: Required<HelpHour>['where']; link: string };
/** The help hours of these learners' own online classes. */
export async function helpHoursFor(db: any, learnerIds: string[], now = new Date()): Promise<FamilyHelp[]> {
  if (!learnerIds.length) return [];
  const pages = await pagesWithHelp(db, lagosToday(now));
  if (!pages.length) return [];
  const { data: people } = await db.from('portal_users').select('id, class_id').in('id', learnerIds);
  const classIds = [...new Set((await Promise.all((people ?? []).map((p: any) => learnerClassIds(db, p)))).flat())];
  if (!classIds.length) return [];
  const { data: rooms } = await db.from('classes').select('academic_offering_id').in('id', classIds);
  const mine = new Set((rooms ?? []).map((r: any) => r.academic_offering_id));
  return pages.filter((p) => mine.has(p.academic_offering_id)).map((p) => ({ title: p.title, when: sayHelp(p.help), where: p.help.where, link: p.help.where === 'app' ? '/dashboard/inbox' : brandContact.whatsapp }));
}
