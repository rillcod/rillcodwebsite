'use client';

import { SchoolView } from '@/components/school/SchoolView';

interface Slot { id: string; start_time: string; subject: string; room: string | null; school_name?: string }

/** A school owner's first page: how the school is doing, and what is happening today. */
export default function SchoolDashboard({ upcomingSlots }: { upcomingSlots: Slot[] }) {
  return (
    <SchoolView today={upcomingSlots.length > 0 && (
      <ul aria-label="Lessons today" className="divide-y divide-border">
        {upcomingSlots.map((slot) => (
          <li key={slot.id} className="flex items-baseline justify-between gap-3 py-2.5">
            <span className="min-w-0 break-words font-semibold text-foreground">{slot.subject}{slot.room && <span className="block text-sm font-normal text-muted-foreground">Room {slot.room}</span>}</span>
            <span className="shrink-0 tabular-nums text-foreground">Today {slot.start_time}</span>
          </li>
        ))}
      </ul>
    )} />
  );
}
