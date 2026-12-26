import { describe, expect, it } from 'vitest';
import { buildClassTeachingHref, buildFlashcardsHref, buildLiveSessionHref } from '@/lib/curriculum/href';
import { joinLiveNotes, parseLiveTeachingLink, splitLiveNotes } from './teaching-delivery';

const href = buildLiveSessionHref({ title: 'Week 3: Lists', classId: 'c', courseId: 'k', schoolId: 's', lessonPlanId: 'plan', week: 3, session: 1 });
const query = new URL(href, 'https://x.test').searchParams;

describe('a live class from the class plan', () => {
  it('brings its school and week, and leaves the audience to the class itself', () => {
    expect(query.get('school_id')).toBe('s');
    expect(query.get('program_id')).toBeNull();
    expect(parseLiveTeachingLink(query.get('notes'))).toMatchObject({ classId: 'c', lessonPlanId: 'plan', week: 3, session: 1 });
  });

  it('keeps the week when a teacher types or clears notes, and never shows it as text', () => {
    const { link, text } = splitLiveNotes(query.get('notes'));
    expect(text).toBe('');
    const saved = joinLiveNotes(link, ' Bring headphones ');
    expect(splitLiveNotes(saved).text).toBe('Bring headphones');
    expect(parseLiveTeachingLink(saved)?.week).toBe(3);
    expect(parseLiveTeachingLink(joinLiveNotes(splitLiveNotes(saved).link, ''))?.week).toBe(3);
  });

  it('leaves ordinary notes alone', () => {
    expect(splitLiveNotes('Bring laptops')).toEqual({ link: null, text: 'Bring laptops' });
    expect(joinLiveNotes(null, '  ')).toBeNull();
  });
});

describe('links inside a week', () => {
  it('returns to the week, and opens a ready deck on its own page', () => {
    expect(buildClassTeachingHref({ classId: 'c', week: 3, session: 1 })).toBe('/dashboard/classes/c?operation=teaching&week=3&session=1');
    expect(buildFlashcardsHref({ deckId: 'd' })).toBe('/dashboard/flashcards/d');
    expect(buildFlashcardsHref({ deckId: 'd', autoGenerate: true })).toContain('deckId=d');
  });
});
