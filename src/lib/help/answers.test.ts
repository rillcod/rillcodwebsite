import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { brandContact } from '@/config/brand';
import { HELP_ANSWERS, automaticReply, findAnswers, needsAPerson } from './answers';

const first = (text: string) => findAnswers(text)[0]?.id;

describe('ready answers', () => {
  it.each([
    ['Good morning, please how do I check my son result', 'result'],
    ['i forgot my password', 'password'],
    ['My daughter cannot log in', 'password'],
    ['How much is the fee?', 'pay'],
    ['I have paid but it is not showing, where do I send receipt', 'receipt'],
    ['I want to register my child', 'join'],
    ['I am the principal, we want a partnership for our school', 'school'],
    ['the card is lost', 'card'],
    ['My child name is wrong', 'wrong-details'],
    ['he was marked wrong in the exam', 'exam'],
    ['Where is your office?', 'reach'],
    ['what time is class tomorrow', 'times'],
  ])('%s', (text, id) => expect(first(text)).toBe(id));

  it('says nothing when it does not know', () => {
    expect(findAnswers('')).toEqual([]);
    expect(findAnswers('zebra umbrella')).toEqual([]);
    expect(findAnswers('how do I please')).toEqual([]);
  });

  it('only points at pages that exist', () => {
    for (const { link } of HELP_ANSWERS) if (link) expect(existsSync(join(process.cwd(), 'src/app', link.href, 'page.tsx')), link.href).toBe(true);
  });

  it('gives our real phone number and email and no made-up promise', () => {
    const all = JSON.stringify(HELP_ANSWERS);
    expect(all).toContain(brandContact.phoneShort);
    expect(all).not.toMatch(/finance@|admissions@|0000|within \d+ hours/);
  });
});

describe('automatic reply on WhatsApp', () => {
  it('answers with the full address of the page', () => expect(automaticReply('check result', 'Ada')?.text).toContain(`${brandContact.siteUrl}/result-check`));
  it('leaves an upset parent to a person', () => {
    expect(needsAPerson('I am very disappointed, I want a refund of my payment')).toBe(true);
    expect(automaticReply('I want to complain about the fee', 'Ada')?.about).toBe('person');
  });
  it('stays quiet when it is not sure', () => expect(automaticReply('ok noted', 'Ada')).toBeNull());
});
