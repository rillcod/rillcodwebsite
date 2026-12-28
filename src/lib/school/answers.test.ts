import { describe, expect, it } from 'vitest';
import { partScores, presence, schoolAnswers, stillToCome } from './answers';
import type { SchoolLearner, SchoolMore, SchoolPictureData } from './picture';

const learner = (id: string, over: Partial<SchoolLearner> = {}): SchoolLearner => ({ id, name: `Child ${id}`, className: 'Basic 4', score: null, before: null, attendance: null, works: 0, exams: 0, parts: {}, good: '', next: '', ...over });
const more: SchoolMore = { teachers: [], money: { owed: 0, invoices: 0, late: 0, due: null }, book: null, topics: null, photos: [], nextTerm: null, failed: [] };
const data = (learners: SchoolLearner[], over: Partial<SchoolPictureData> = {}): SchoolPictureData => ({
  schoolId: 's', schoolName: 'S', now: { learners: learners.length, classes: 1 }, terms: [], periods: [], activity: { reports: 0, exams: 0, works: 0, lessons: 0, recent: [] }, term: { key: '2025-3', label: 'Third Term 2025/2026', current: false }, currentTerm: 'First Term 2026/2027',
  waiting: false, learners, history: [], change: null, headline: '', more, ...over,
});
const three = (parts: SchoolLearner['parts'], score: number | null = 60) => ['a', 'b', 'c'].map((id) => learner(id, { parts, score }));

describe('the questions a school owner asks', () => {
  it('answers from the marks, best and weakest part named', () => {
    const say = schoolAnswers(data(three({ theory: 50, practical: 80, attendance: 90 })));
    expect(say.result?.say).toBe('Every learner with a result scored 50 or more.');
    expect(say.parts?.say).toBe('Practical work and projects, at 80%. Exams need the most work, at 50%.');
    expect(say.come?.say).toBe('Yes. Attendance is 90%.');
  });
  it('says nothing about a thing nobody recorded, and lists it as still to come', () => {
    const empty = data([learner('a')]);
    expect(Object.keys(schoolAnswers(empty))).toEqual(['money']);
    expect(stillToCome(empty)).toEqual(['Results for Third Term 2025/2026', 'Attendance for Third Term 2025/2026', 'The full school report', 'Photos of your classes at work']);
  });
  it('believes the register before the attendance written on report cards', () => {
    expect(presence(three({ attendance: 90 }))).toMatchObject({ percent: 90, from: 'report cards' });
    expect(presence([...three({ attendance: 90 }), learner('d', { attendance: { came: 1, marked: 2 } })])).toMatchObject({ percent: 50, from: 'register', learners: 1 });
    expect(partScores(three({ theory: 10 }).slice(0, 2))).toEqual([]);
  });
  it('is honest when results fall and when money is owed', () => {
    const change = { from: 'A', to: 'B', learners: 9, before: 70, after: 64, moved: [] };
    const say = schoolAnswers(data(three({}), { change, more: { ...more, money: { owed: 288000, invoices: 1, late: 1, due: '2026-06-01' } } }));
    expect(say.better?.say).toBe('Not this time. The 9 learners with results in both terms went down by 6.');
    expect(say.money?.say).toBe('Yes, ₦288,000 on 1 invoice. It was due on 1 June 2026.');
  });
  it('does not call a part missing when it only failed to open', () => {
    expect(stillToCome(data(three({ attendance: 90 }), { more: { ...more, photos: null, failed: ['report book', 'photos'] } }))).toEqual([]);
  });
});
