import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { brandContact, brandContactFooterLine, contactInfo } from './brand';
import { clockWords, officeOpenDays, officeScript, rememberOffice, USUAL_OFFICE } from './office';
import { PLATFORM_RULES, readRules, sectionProblem } from '@/lib/config/platform-rules';

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const path = join(dir, e.name);
  return e.isDirectory() ? files(path) : /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [path] : [];
});

describe('our office', () => {
  afterEach(() => rememberOffice(null));

  it('says the usual address and hours until something is saved', () => {
    expect(brandContact.address).toBe('No 26 Ogiesoba Avenue, Off Airport Road, GRA, Benin City, Edo State, Nigeria');
    expect(brandContact.hours).toBe('Monday – Friday, 8am – 4pm');
    expect(sectionProblem('lms.ops.office', readRules('lms.ops.office', null))).toBeNull();
  });

  it('gives a saved address everywhere at once', () => {
    rememberOffice({ office_street: '5 New Road,', office_city: 'Ekpoma, Edo State, Nigeria', office_days: 'mon-sat', office_opens: '09:30', office_closes: '12:00' });
    expect(brandContact.address).toBe('5 New Road, Ekpoma, Edo State, Nigeria');
    expect(brandContact.addressShort).toBe('5 New Road, Ekpoma');
    expect(contactInfo.address).toBe(brandContact.address);
    expect(brandContactFooterLine()).toContain('5 New Road');
    expect(brandContact.hours).toBe('Monday – Saturday, 9:30am – 12pm');
    expect(officeOpenDays().at(-1)).toBe('Saturday');
  });

  it('keeps the usual one for a blank, and lets no page code in', () => {
    rememberOffice({ office_street: '  ', office_city: '</script><b>x' });
    expect(brandContact.addressStreet).toBe(USUAL_OFFICE.office_street);
    expect(officeScript()).not.toContain('<');
    expect(clockWords('00:15')).toBe('12:15am');
  });

  it('has every answer on the Settings page', () => {
    // The Google page is asked for beside them, but it is not part of the address.
    expect(Object.keys(PLATFORM_RULES['lms.ops.office'].rules).filter((key) => key !== 'google_review_link').sort()).toEqual(Object.keys(USUAL_OFFICE).sort());
  });

  it('is written in one place only', () => {
    const typed = files('src').filter((f) => !/config[\\/]office\.ts$/.test(f) && /26 Ogiesoba|8am (–|to) 5pm/.test(readFileSync(f, 'utf8')));
    expect(typed.map((f) => f.replace(/\\/g, '/'))).toEqual([]);
  });

  it('is never fixed when a file loads, which would keep an old address', () => {
    const early = files('src').flatMap((f) => readFileSync(f, 'utf8').split(/\r?\n/).flatMap((line, i) =>
      /^(export )?const \w+\s*=.*\b(brandContact\.(address\w*|hours|opens|closes)|contactInfo\.address)/.test(line)
      || /^  \w+:\s*(brandContact\.(address\w*|hours)|contactInfo\.address),/.test(line) ? [`${f}:${i + 1}`] : []));
    expect(early).toEqual([]);
  });
});
