import { describe, expect, it, vi } from 'vitest';
import { createShelf, pickTermReport } from './marked-work';

const now = { term: 'First Term', period: '2026/2027' };
const row = (id: string, course_id: string | null, course_name: string, report_term = 'First Term', report_period = '2026/2027') => ({ id, course_id, course_name, report_term, report_period });

describe('opening the right report', () => {
  const rows = [row('new', 'web', 'Websites'), row('py', 'py', 'Python'), row('old', 'py', 'Python', 'Third Term', '2025/2026')];
  it('opens the course being marked, not the newest one saved', () => {
    expect(pickTermReport(rows, { ...now, courseId: 'py' }).report?.id).toBe('py');
  });
  it('never opens another year with the same term name', () => {
    expect(pickTermReport([row('x', 'py', 'Python', 'First Term', '2025/2026')], { ...now, courseId: 'py' }).report).toBeNull();
  });
  it('falls back to the course name, and to nothing when the course differs', () => {
    expect(pickTermReport([row('n', null, 'PYTHON')], { ...now, courseId: 'py', courseName: 'Python' }).report?.id).toBe('n');
    expect(pickTermReport(rows, { ...now, courseId: 'art', courseName: 'Art' }).report).toBeNull();
  });
});

describe('work fetched early', () => {
  it('is used once, then read again', async () => {
    const shelf = createShelf();
    const read = vi.fn(async () => read.mock.calls.length);
    await shelf.keep('a', read);
    await shelf.keep('a', read);
    expect(await shelf.take('a', read)).toBe(1);
    expect(await shelf.take('a', read)).toBe(2);
  });
  it('is read again when it is old, or when the early read failed', async () => {
    let time = 0;
    const shelf = createShelf(100, () => time);
    await shelf.keep('a', async () => 'early');
    time = 101;
    expect(await shelf.take('a', async () => 'fresh')).toBe('fresh');
    const failing = shelf.keep('b', async () => { throw new Error('offline'); });
    const taken = shelf.take('b', async () => 'fresh');
    await expect(failing).rejects.toThrow('offline');
    expect(await taken).toBe('fresh');
  });
});
