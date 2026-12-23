import { describe, expect, it } from 'vitest';
import { gradeThatFits, looksUntidy, NEW_LEARNER, planAdditions, readTypedLine, splitTypedNames, suggestLearners, type ClassLearner } from './add-learners';
import { joiningRange, parseBandLabel } from './naming';

const person = (id: string, full_name: string, extra: Partial<ClassLearner> = {}): ClassLearner => ({ id, full_name, grade: 'Basic 2', class_id: 'c2', ...extra });
const school = [
  person('ada', 'Ada Obi'),
  person('sam1', 'Samuel Agha'),
  person('sam2', 'Samuel Okoro'),
  person('chi', 'Chinedu Eze', { requires_transfer_request: true }),
];
const plan = (text: string, more: object = {}) => planAdditions({ text, school, roster: [person('joy', 'Joy Ade')], ...more });

describe('grade when joining a class', () => {
  const band = (label: string) => parseBandLabel(label);
  it('keeps a grade the class already covers', () => {
    expect(gradeThatFits('Basic 2', band('Basic 1-3'))).toBe('Basic 2');
  });
  it('uses the nearest grade when it does not', () => {
    expect(gradeThatFits('Basic 3', band('Basic 4-6'))).toBe('Basic 4');
    expect(gradeThatFits('Basic 5', band('JSS 1-3'))).toBe('JSS 1');
    expect(gradeThatFits('Basic 5', band('Basic 1-3'))).toBe('Basic 3');
    expect(gradeThatFits(null, band('JSS 1-3'))).toBe('JSS 1');
  });
});

describe('a class that mixes levels', () => {
  it('never regrades a learner because of a stored range', () => {
    for (const name of ['Quincy · Teen Dev · Ai / Web Apps', 'Abundant Grace · Teen Dev · JSS 1 - SS 3', 'Abundant Grace · Young Innov · KG 3 & Basic 1 - 3']) {
      expect(joiningRange({ name })).toBeNull();
      expect(gradeThatFits('SS 2', joiningRange({ name }))).toBe('SS 2');
    }
    expect(joiningRange({ name: 'Key To Success · Young Innov · Basic 1 - 6' })).toMatchObject({ low: 1, high: 6 });
  });
});

describe('suggestions while typing', () => {
  const people = [
    person('1', 'Chinedu Eze', { grade: 'SS 1' }), person('2', 'Chidi Obi', { grade: 'Basic 3', is_feeder_promotion: true }),
    person('3', 'Bola Chima', { class_id: null, grade: 'Basic 4' }), person('4', 'A Musa'),
  ];
  const ids = (typed: string) => suggestLearners(typed, people, parseBandLabel('Basic 4-6')).map((p) => p.id);
  it('puts the likeliest to join first', () => expect(ids('chi')).toEqual(['2', '1', '3']));
  it('forgives a wrong letter and finds a grade', () => {
    expect(ids('Chinedo')).toEqual(['1']);
    expect(ids('Basic 3')).toEqual(['2']);
  });
  it('does not match a lone initial', () => expect(ids('zainab')).toEqual([]));
  it('asks before making an account for a misspelt name', () => expect(plan('Chinedo')[0]).toMatchObject({ status: 'ask' }));
});

describe('typed names', () => {
  it('reads numbered lists, commas, grades and emails', () => {
    expect(splitTypedNames('1. Ada Obi - Basic 2\n2) Samuel Agha, Chinedu Eze\nada obi - basic 2')).toEqual(['Ada Obi - Basic 2', 'Samuel Agha', 'Chinedu Eze']);
    expect(splitTypedNames('Ada Obi, JSS 2, ada@x.com')).toEqual(['Ada Obi, JSS 2, ada@x.com']);
    expect(readTypedLine('Ada Obi, JSS 2, ada@x.com')).toEqual({ name: 'Ada Obi', grade: 'JSS 2' });
  });
});

describe('grades in a pasted list', () => {
  it('gives a grade heading to the names under it, unless a name has its own', () => {
    const lines = splitTypedNames('JSS 2:\nAda Obi\nSam Agha - JSS 3\nBasic 4\nJoy Ade, joy@x.com');
    expect(lines.map(readTypedLine)).toEqual([
      { name: 'Ada Obi', grade: 'JSS 2' }, { name: 'Sam Agha', grade: 'JSS 3' }, { name: 'Joy Ade', grade: 'Basic 4' },
    ]);
  });
  it('carries the arm written under a grade', () => {
    const rows = plan('JSS 2\nA\nAda Obi\nC:\nNgozi Bright\nTobi Lawal - JSS 3 B\nJSS 1\nSade Cole');
    expect(rows.map((r) => [r.name, r.grade, r.arm])).toEqual([
      ['Ada Obi', 'JSS 2', 'A'], ['Ngozi Bright', 'JSS 2', 'C'], ['Tobi Lawal', 'JSS 3', 'B'], ['Sade Cole', 'JSS 1', null],
    ]);
  });
  it('keeps every class apart when a list has several', () => {
    const rows = plan('JSS1 STUDENTS\n1. Ada Obi\n\nJSS TWO:\n1. Ngozi Bright\nJSS 3: Tobi Lawal, Sade Cole\nJSS 1-3\nUche Dan');
    expect(rows.map((r) => [r.name, r.grade])).toEqual([['Ada Obi', 'JSS 1'], ['Ngozi Bright', 'JSS 2'], ['Tobi Lawal', 'JSS 3'], ['Sade Cole', 'JSS 3'], ['Uche Dan', null]]);
  });
  it('knows a pasted table from a plain list', () => {
    expect(looksUntidy('Ada Obi\nSamuel Agha - JSS 2')).toBe(false);
    expect(looksUntidy('Ada Obi\t08031234567\tJSS 2')).toBe(true);
  });
});

describe('what will happen to each name', () => {
  it('knows who is here, who will move, who is new and who needs the other teacher', () => {
    expect(plan('Joy Ade\nObi Ada\nNgozi Bright\nChinedu Eze').map((r) => r.status)).toEqual(['here', 'move', 'new', 'locked']);
    expect(plan('Chinedu Eze', { mayTake: true })[0].status).toBe('move');
  });
  it('asks instead of guessing', () => {
    expect(plan('Samuel')[0]).toMatchObject({ status: 'ask', person: null });
    expect(plan('Samuel')[0].options.map((o) => o.id).sort()).toEqual(['sam1', 'sam2']);
    expect(plan('Samuel Aghaa')[0].status).toBe('ask');
    expect(plan('Ngozi Bright', { hints: { 'ngozi bright': ['ada'] } })[0].status).toBe('ask');
  });
  it('finds people from part of a name', () => {
    expect(plan('Samuel Ag')[0]).toMatchObject({ status: 'ask' });
    expect(plan('Chin')[0].options.map((o) => o.id)).toEqual(['chi']);
  });
  it('follows the answer, but never makes a second account with the very same name', () => {
    expect(plan('Samuel', { answers: { samuel: 'sam2' } })[0]).toMatchObject({ status: 'move', person: { id: 'sam2' } });
    expect(plan('Samuel Aghaa', { answers: { 'samuel aghaa': NEW_LEARNER } })[0].status).toBe('new');
    expect(plan('Ada Obi', { answers: { 'ada obi': NEW_LEARNER } })[0]).toMatchObject({ status: 'move', canBeNew: false });
  });
});
