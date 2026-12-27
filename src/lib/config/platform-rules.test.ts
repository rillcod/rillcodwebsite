import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isQuietTime, PLATFORM_RULES, publishBlocked, readRules, RULE_SECTIONS, sectionProblem } from './platform-rules';

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const path = join(dir, e.name);
  return e.isDirectory() ? files(path) : /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [path] : [];
});
const db = (value: unknown) => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: value === undefined ? null : { value: JSON.stringify(value) }, error: null }) }) }) }) }) as any;

describe('platform rules', () => {
  it('shows no rule that nothing obeys', () => {
    const code = files('src').filter((f) => !/platform-rules\.ts$/.test(f)).map((f) => readFileSync(f, 'utf8')).join('\n');
    const own = readFileSync('src/lib/config/platform-rules.ts', 'utf8');
    const obeyedHere = own.slice(own.indexOf('export function isQuietTime'));
    const dead = RULE_SECTIONS.flatMap((s) => Object.keys(PLATFORM_RULES[s].rules)).filter((key) => !code.includes(key) && !obeyedHere.includes(key));
    expect(dead).toEqual([]);
  });

  it('keeps the usual value where nothing usable was saved', () => {
    const rules = readRules('lms.ops.communication', JSON.stringify({ student_dm_daily_limit: 'many', parent_dm_daily_limit: 5, old_rule: 1 }));
    expect(rules.student_dm_daily_limit).toBe(12);
    expect(rules.parent_dm_daily_limit).toBe(5);
    expect(rules).not.toHaveProperty('old_rule');
    expect(readRules('lms.ops.promotion', '{broken').min_attendance_pct).toBe(70);
  });

  it('says plainly what to correct', () => {
    const good = readRules('lms.ops.communication', null);
    expect(sectionProblem('lms.ops.communication', good)).toBeNull();
    expect(sectionProblem('lms.ops.communication', { ...good, student_dm_daily_limit: 0 })).toMatch(/from 1 to 200/);
    expect(sectionProblem('lms.ops.communication', { ...good, quiet_hours_start: '9pm' })).toMatch(/enter a time/);
  });

  it('holds reminders through the night, Nigerian time', () => {
    const night = { quiet_hours_start: '21:00', quiet_hours_end: '06:00' };
    expect(isQuietTime(night, new Date('2027-01-11T00:00:00Z'))).toBe(true);
    expect(isQuietTime(night, new Date('2027-01-11T04:59:00Z'))).toBe(true);
    expect(isQuietTime(night, new Date('2027-01-11T05:00:00Z'))).toBe(false);
    expect(isQuietTime(night, new Date('2027-01-11T20:00:00Z'))).toBe(true);
    expect(isQuietTime({ quiet_hours_start: '08:00', quiet_hours_end: '08:00' }, new Date())).toBe(false);
  });

  it('keeps publishing for an admin only when asked to', async () => {
    expect(await publishBlocked(db(undefined), 'teacher', 'report')).toBeNull();
    expect(await publishBlocked(db({ report_publish_needs_approval: true }), 'teacher', 'report')).toMatch(/admin publishes results/);
    expect(await publishBlocked(db({ report_publish_needs_approval: true }), 'admin', 'report')).toBeNull();
    expect(await publishBlocked(db({ report_publish_needs_approval: true }), 'teacher', 'lesson')).toBeNull();
  });
});
