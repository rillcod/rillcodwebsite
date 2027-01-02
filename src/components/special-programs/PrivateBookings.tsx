'use client';

import { sayTime } from '@/lib/timetable/class-times';
import { clashes, isFree, isPaid, sayLessons, type PrivateLessons } from '@/lib/special-programs/private-lessons';
import type { BookedLearner } from '@/lib/special-programs/private-bookings';
import { lagosToday } from '@/lib/special-programs/small-group';
import type { SpecialProgramPage } from '@/lib/special-programs/types';
import { WaitingList } from '@/components/special-programs/WaitingList';
import { manualWhatsAppUrl } from '@/lib/whatsapp/approval';

const say = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' });
const near = (iso: string, today: string) => (Date.parse(iso) - Date.parse(today)) / 86_400_000 <= 14;

/** Who has private lessons, and whose are nearly over. Writing to a family is always done by a person. */
export function PrivateBookings({ lessons, bookings, waiting, link }: { lessons: PrivateLessons; bookings: BookedLearner[]; waiting: NonNullable<SpecialProgramPage['waiting']>; link: string }) {
  const today = lagosToday();
  const teacher = (id: string) => lessons.teachers.find((t) => t.id === id)?.name ?? 'A teacher no longer listed';
  const paid = bookings.filter(isPaid);
  const soon = (iso: string) => Date.parse(today) - Date.parse(iso) < 14 * 86_400_000;
  const joined = (b: BookedLearner) => paid.some((o) => o.email === b.email && o.child.toLowerCase() === b.child.toLowerCase());
  // A free lesson stays on the list for two weeks after it, or until the family joins.
  const free = bookings.filter((b) => isFree(b.booking) && soon(b.booking.from) && !joined(b)).sort((a, b) => a.booking.from.localeCompare(b.booking.from));
  const now = paid.filter((b) => b.booking.until >= today).sort((a, b) => a.booking.until.localeCompare(b.booking.until));
  const hit = clashes(now, lessons.minutes);
  const carriesOn = (b: BookedLearner) => paid.some((o) => o.id !== b.id && o.email === b.email && o.child.toLowerCase() === b.child.toLowerCase() && o.booking.from > b.booking.until);
  return (
    <div className="rounded-xl border border-border p-3 text-sm">
      <p className="font-semibold text-foreground">{now.length ? `${now.length} private ${now.length === 1 ? 'booking' : 'bookings'}` : 'No private lessons booked yet'}</p>
      {!lessons.teachers.some((t) => t.times.length) && <p className="mt-1 text-amber-800 dark:text-amber-300">No teacher has free times yet, so families cannot book. Open the page settings to add them.</p>}
      {free.length > 0 && (
        <>
          <p className="mt-3 font-semibold text-foreground">Free first lessons</p>
          <ul className="mb-3 divide-y divide-border">
            {free.map((b) => {
              const when = `${say(b.booking.from)}, ${sayTime(b.booking.times[0].start)}`;
              const over = b.booking.from < today;
              return (
                <li key={b.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
                  <p><strong className="text-foreground">{b.child}</strong> <span className="text-muted-foreground">with {teacher(b.booking.teacher)}, {when}</span></p>
                  <div className="flex gap-4">
                    <a target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center font-semibold text-primary"
                      href={manualWhatsAppUrl(b.phone, over
                        ? `Hello ${b.parent}. We enjoyed having ${b.child} in the free lesson. To go on, choose the times that suit you here: ${link}#register`
                        : `Hello ${b.parent}. ${b.child}'s free lesson is on ${when}, Nigerian time. Please join with this link: `)}>{over ? 'Ask to join' : 'Send the lesson link'}</a>
                    <a href={`tel:${b.phone}`} className="flex min-h-11 items-center font-semibold text-primary">{b.phone}</a>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
      <ul className="mt-1 divide-y divide-border">
        {now.map((b) => (
          <li key={b.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
            <div className="min-w-0">
              <p><strong className="text-foreground">{b.child}</strong> <span className="text-muted-foreground">with {teacher(b.booking.teacher)}</span></p>
              <p className="text-muted-foreground">{sayLessons(b.booking.times, lessons.minutes)}. {b.booking.from > today ? `Starts ${say(b.booking.from)}, ends` : 'Ends'} {say(b.booking.until)}.{b.status === 'pending_verification' ? ' Bank transfer not checked yet.' : ''}</p>
              {hit.has(b.id) && <p className="font-semibold text-rose-700 dark:text-rose-300">Another child has the same teacher and time. Agree a new time with one family.</p>}
            </div>
            <div className="flex gap-4">
              {near(b.booking.until, today) && !carriesOn(b) && (
                <a target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center font-semibold text-primary"
                  href={manualWhatsAppUrl(b.phone, `Hello ${b.parent}. ${b.child}'s private lessons with Rillcod end on ${say(b.booking.until)}. To carry on, please use this link: ${link}?again=${b.id}#register`)}>Ask to carry on</a>
              )}
              <a href={`tel:${b.phone}`} className="flex min-h-11 items-center font-semibold text-primary">{b.phone}</a>
            </div>
          </li>
        ))}
      </ul>
      <WaitingList waiting={waiting} what="lesson time" link={link} />
    </div>
  );
}
