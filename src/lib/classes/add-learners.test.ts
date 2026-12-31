import { describe, expect, it } from 'vitest';
import { gradeThatFits, homesFor, looksUntidy, NEW_LEARNER, phonesInList, planAdditions, readTypedLine, splitTypedNames, suggestLearners, type ClassLearner } from './add-learners';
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

describe('a name and its class written together', () => {
  it('reads the class however it is written', () => {
    const read = (line: string) => plan(line).map((r) => [r.name, r.grade, r.arm]);
    for (const line of ['Uche Dan JSS 2', 'Uche Dan jss2', 'Uche Dan, JSS Two', 'Uche Dan (JSS II)', 'Uche Dan in J.S.S 2', 'JSS 2 Uche Dan', 'Uche Dan class JSS 2']) expect(read(line), line).toEqual([['Uche Dan', 'JSS 2', null]]);
    expect(read('Uche Dan jss two b')).toEqual([['Uche Dan', 'JSS 2', 'B']]);
    expect(read('Uche Dan primary four')).toEqual([['Uche Dan', 'Basic 4', null]]);
    expect(read('Grace Victor')).toEqual([['Grace Victor', null, null]]);
  });
  it('keeps boy or girl out of the name', () => {
    const read = (line: string) => plan(line).map((r) => [r.name, r.grade, r.sex]);
    for (const line of ['Uche Dan, JSS 2, F', 'Uche Dan JSS 2 F', 'Uche Dan, Female, JSS 2', 'Uche Dan - JSS 2 (girl)', 'JSS 2\nUche Dan, F']) expect(read(line), line).toEqual([['Uche Dan', 'JSS 2', 'female']]);
    expect(read('Uche Dan')).toEqual([['Uche Dan', null, null]]);
    expect(read('Musa F')).toEqual([['Musa F', null, null]]);
    expect(plan('Uche Dan, JSS 2, F').map((r) => r.line)).toEqual(plan(plan('Uche Dan, JSS 2, F')[0].line).map((r) => r.line));
  });
  it('tells two learners with one name apart by the class written', () => {
    const two = (a: string | null, b: string | null) => planAdditions({ text: 'Uche Dan JSS 2', roster: [], school: [{ id: 'a', full_name: 'Uche Dan', grade: a }, { id: 'b', full_name: 'Dan Uche', grade: b }] })[0];
    expect(two('Basic 2', 'JSS 1')).toMatchObject({ status: 'move', person: { id: 'b' } });
    expect(two('JSS 2', 'JSS 1').status).toBe('ask');
    expect(two('JSS 2', null).status).toBe('ask');
    expect(two('Basic 2', 'Basic 3').status).toBe('ask');
  });
  it('finds the class each name belongs to, and asks when two would do', () => {
    const cls = (id: string, name: string, canAdd = true) => ({ id, name, band: joiningRange({ name }), canAdd });
    const teen = cls('t', 'Test · Teen Dev · JSS 1-3');
    expect(homesFor('JSS 2', 'Test · Young Innov · Basic 4-6', [teen, cls('y', 'Test · Young Innov · Basic 1-3')]).sure?.id).toBe('t');
    expect(homesFor('JSS 2', 'Test · Young Innov · Basic 4-6', [teen, cls('r', 'Test · Robotics · JSS 2')])).toMatchObject({ sure: null, options: [{ id: 't' }, { id: 'r' }] });
    expect(homesFor('JSS 2', 'Test · Robotics · Basic 4-6', [teen, cls('r', 'Test · Robotics · JSS 2')]).sure?.id).toBe('r');
    expect(homesFor('JSS 2', 'Test · Young Innov · Basic 4-6', [cls('t', teen.name, false)])).toEqual({ sure: null, options: [] });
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

describe('a badly copied name', () => {
  it('asks before making a second account, and still lets a new learner be new', () => {
    const plan = (answers?: Record<string, string>) => planAdditions({ text: 'Kevin Omasuehe Adetabawen -', roster: [], school: [{ id: 'old', full_name: 'Omasueno Adetebamen' }], answers } as any)[0];
    expect(plan()).toMatchObject({ status: 'ask', options: [{ id: 'old' }], canBeNew: true });
    expect(plan({ [plan().key]: NEW_LEARNER }).status).toBe('new');
  });
});

describe('parent numbers written beside names', () => {
  const list = '1. Ada Obi, 08031234567\nSam Agha - 0803 123 4568\nJoy Peter Basic 2 +234 803 123 4569\nBola Ade';
  it('are not taken for names', () => {
    expect(splitTypedNames(list).map((l) => readTypedLine(l).name)).toEqual(['Ada Obi', 'Sam Agha', 'Joy Peter', 'Bola Ade']);
    expect(readTypedLine(splitTypedNames(list)[2]).grade).toBe('Basic 2');
    expect(looksUntidy(list)).toBe(false);
  });
  it('are kept for the right learner, in any order of the names', () => {
    const phone = phonesInList(list);
    expect([phone('Obi Ada'), phone('Sam Agha'), phone('Joy Peter'), phone('Bola Ade')]).toEqual(['08031234567', '08031234568', '08031234569', null]);
    expect(phonesInList('Ada Obi\t08031234567\tJSS 2')('Ada Obi')).toBe('08031234567');
  });
  it('are left out when the list disagrees with itself', () => {
    expect(phonesInList('Ada Obi 08031234567\nAda Obi 08039999999')('Ada Obi')).toBeNull();
    expect(phonesInList('Ada Obi, Sam Agha 08031234567')('Ada Obi')).toBeNull();
  });
});
