import 'server-only';
import { brandContact } from '@/config/brand';
import { getAllowedSchoolIds } from '@/lib/auth/school-scope';
import { loadWhoPaid } from '@/lib/finance/load-who-paid';
import { nextTerm, topics } from '@/lib/school/load-more';
import { longDay, naira } from '@/lib/school/answers';
import type { Values } from './ready';

type Me = { id: string; role: string; school_id: string | null };
const fine = <T,>(result: { data: T; error: any }): T => { if (result.error) throw new Error(result.error.message); return result.data; };

/** What the system already knows, so nobody types it. A fact that cannot be read is simply asked for. */
export async function messageFacts(db: any, me: Me, wantedSchool: string | null): Promise<Values> {
  const allowed = me.role === 'admin' ? null : me.role === 'school' ? new Set([me.school_id].filter(Boolean) as string[]) : await getAllowedSchoolIds(me.id, me);
  const schoolId = wantedSchool ? (!allowed || allowed.has(wantedSchool) ? wantedSchool : null) : allowed?.size === 1 ? [...allowed][0] : null;
  const part = <T,>(name: string, work: Promise<T>) => work.catch((cause) => { console.error(`[message facts: ${name}]`, cause); return null; });
  const [school, term, next, learnt, money, news, join] = await Promise.all([
    schoolId ? part('school', db.from('schools').select('name').eq('id', schoolId).maybeSingle().then(fine) as Promise<{ name: string } | null>) : null,
    part('term', db.from('academic_terms').select('term_label, academic_year').eq('is_current', true).limit(1).maybeSingle().then(fine) as Promise<{ term_label: string; academic_year: string } | null>),
    part('next term', nextTerm(db)),
    schoolId ? part('topics', topics(db, schoolId)) : null,
    schoolId ? part('fee', loadWhoPaid(db, schoolId, { role: me.role, light: true })) : null,
    part('newsletter', newestNewsletter(db, me, schoolId)),
    schoolId ? part('join link', db.from('join_links').select('code').eq('school_id', schoolId).maybeSingle().then(fine) as Promise<{ code: string } | null>) : null,
  ]);
  const lines = (learnt?.classes ?? []).flatMap((c) => {
    const done = c.weeks.filter((w) => w.when === 'taught' && w.topic).slice(-3).map((w) => w.topic);
    return done.length ? [`- ${c.name.split('·').pop()!.trim()}: ${[...new Set(done)].join('; ')}`] : [];
  });
  // Classes with prices of their own cannot be told one price.
  const fee = money && money.terms.fee > 0 && !Object.values(money.terms.classPrices).some((price) => price && Number(price) !== money.terms.fee) ? money.terms.fee : 0;
  const values: Values = {
    month: new Date().toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'Africa/Lagos' }),
    'results page': `${brandContact.siteUrl}/result-check`, 'office phone': brandContact.phoneShort,
  };
  const put = (name: string, value: string | null | undefined | false) => { if (value) values[name] = value; };
  put('school', school?.name);
  put('term', term && `${term.term_label} ${term.academic_year}`);
  put('first day of next term', next?.starts && longDay(next.starts));
  put('topics learnt', lines.join('\n'));
  put('fee', fee > 0 && naira(fee));
  put('how to pay', money && fee > 0 && (money.terms.how === 'school' ? 'Please pay it together with the school fees.' : 'Please pay it to the school, and keep your receipt.'));
  put('newsletter title', news?.title); put('newsletter link', news && `${brandContact.siteUrl}/news/${news.id}`);
  put('join link', join && `${brandContact.siteUrl}/join/${join.code}`);
  return values;
}

/** The last newsletter families may read: Rillcod's own, or this person's. */
async function newestNewsletter(db: any, me: Me, schoolId: string | null) {
  const { data, error } = await db.from('newsletters').select('id, title, author_id, school_id').eq('status', 'published').in('scheduled_target', FOR_FAMILIES).order('published_at', { ascending: false }).limit(20);
  if (error) throw new Error(error.message);
  return ((data ?? []) as Array<{ id: string; title: string; author_id: string | null; school_id: string | null }>).find((n) => n.author_id === me.id || !n.school_id || n.school_id === schoolId) ?? null;
}
/** Only a newsletter sent to families opens without a password. One for teachers or schools stays inside. */
export const FOR_FAMILIES = ['all', 'parents', 'students'];
