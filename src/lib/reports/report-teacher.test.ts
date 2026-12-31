import { describe, expect, it } from 'vitest';
import { teacherForReport } from './report-teacher';

const cls = { portal_users: { id: 't', full_name: 'Testa Teacher' } };
describe('the teacher named on a new result', () => {
  it('is the teacher who writes it', () => { expect(teacherForReport({ office: false, ownName: 'Other Teacher', cls })).toBe('Other Teacher'); });
  it('is the class teacher when the office writes', () => {
    expect(teacherForReport({ office: true, ownName: 'Office', cls })).toBe('Testa Teacher');
    expect(teacherForReport({ office: true, ownName: 'Office', cls, already: 'Office' })).toBe('Testa Teacher');
    expect(teacherForReport({ office: true, ownName: 'Office', cls: { portal_users: [cls.portal_users] } })).toBe('Testa Teacher');
  });
  it('keeps a name the office typed, and never makes one up', () => {
    expect(teacherForReport({ office: true, ownName: 'Office', cls, already: 'Typed Name' })).toBe('Typed Name');
    expect(teacherForReport({ office: true, ownName: 'Office', cls: null })).toBe('');
  });
});
