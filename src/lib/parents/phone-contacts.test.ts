import { describe, expect, it } from 'vitest';
import { buildContacts, classCodes, contactFile, contactState, numberLooksRight, schoolCodes, sharedGrades } from './phone-contacts';

const NAMES = ['ABUNDANT GRACE MONTESSORRI SCHOOL', 'FRANEJ HIGH SCHOOL', 'FRANEJ MONTESSORI SCHOOL', 'FRANEJ MONTESSORRI SCHOOL(GRA)', 'QUINCY ACADEMY', 'QUINCY PREPARATORY SECONDARY SCHOOL', 'St Peter Catholic School', 'St. Bryan Imperial Schools', 'WINROSE GROUP OF SCHOOLS ( BASIC )', 'WINROSE GROUP OF SCHOOLS ( SECONDARY )', 'WORD OF FAITH GROUP OF SCHOOLS'];

describe('short names of schools', () => {
  const codes = schoolCodes(NAMES.map((name) => ({ id: name, name })));
  it('are never the same for two schools', () => expect(new Set(codes.values()).size).toBe(NAMES.length));
  it('read like the school', () => {
    expect(codes.get('ABUNDANT GRACE MONTESSORRI SCHOOL')).toBe('ABU');
    expect(codes.get('WORD OF FAITH GROUP OF SCHOOLS')).toBe('WOF');
    expect(codes.get('FRANEJ HIGH SCHOOL')).toBe('FRAH');
    expect(codes.get('FRANEJ MONTESSORRI SCHOOL(GRA)')).toBe('FRAG');
    expect(codes.get('WINROSE GROUP OF SCHOOLS ( SECONDARY )')).toBe('WINS');
  });
  it('use the word that tells two alike schools apart', () => {
    const two = schoolCodes([{ id: 'a', name: 'HENSON DEMONSTRATION SCHOOLS (GRA)' }, { id: 'b', name: 'HENSON DEMONSTRATION SCHOOLS (UGBOR CAMPUS)' }]);
    expect([two.get('a'), two.get('b')]).toEqual(['HENG', 'HENU']);
  });
  it('stay as they were kept', () => {
    const kept = schoolCodes([{ id: 'a', name: 'Quincy Academy', short_code: 'QUI' }, { id: 'b', name: 'Quincy Preparatory' }]);
    expect(kept.get('a')).toBe('QUI');
    expect(kept.get('b')).toBe('QUIP');
  });
});

describe('short names of classes', () => {
  it('use the grades, and the programme only when two would look the same', () => {
    const codes = classCodes([
      { id: '1', name: 'Regila · Young Innovators · Basic 4-6', school_id: 's' }, { id: '2', name: 'Regila · Teen Developers · JSS 1-3', school_id: 's' },
      { id: '3', name: 'Regila · AI Film Studio · JSS 1-3', school_id: 's' }, { id: '4', name: 'Other · Teen Developers · JSS 1-3', school_id: 't' },
      { id: '5', name: 'Summer School 2026', school_id: null }, { id: '6', name: 'Regila · Young Innovators · Basic 1', school_id: 's' },
    ]);
    expect([...codes.values()]).toEqual(['Basic4-6', 'JSS1-3 TD', 'JSS1-3 AFS', 'JSS1-3', 'SS2026', 'Basic1']);
  });
});

describe('classes that run over two levels', () => {
  it('show where they start and end', () => {
    const codes = classCodes([{ id: '1', name: 'Abundant Grace · Teen Dev · JSS 1 - SS 3', school_id: 's' }, { id: '2', name: 'Abundant Grace · Young Innov · KG 3 & Basic 1 - 3', school_id: 's' }]);
    expect([...codes.values()]).toEqual(['JSS1-SS3', 'Nursery3-Basic3']);
  });
});

describe('contacts', () => {
  const schools = new Map([['s', 'REG']]), classes = new Map([['a', 'Basic4-6'], ['b', 'JSS1-3']]);
  const row = (learnerId: string, learner: string, classId: string, name: string, phone: string | null) => ({ learnerId, learner, schoolId: 's', classId, parents: [{ name, phone }] });
  it('put brothers and sisters under one number', () => {
    const list = buildContacts([row('1', 'Ada Obi', 'a', 'Mrs Obi', '2348031112222'), row('2', 'Musa Obi', 'b', 'Parent/Guardian', '2348031112222'), row('3', 'Efe Ojo', 'a', 'Parent', null)], schools, classes);
    expect(list).toEqual([{ phone: '2348031112222', name: 'REG Basic4-6 Ada Obi, REG JSS1-3 Musa Obi (Mrs Obi)', parent: 'Mrs Obi', learners: ['Ada Obi', 'Musa Obi'], learnerIds: ['1', '2'], userIds: [], classIds: ['a', 'b'], schoolIds: ['s'], tags: [{ classId: 'a', tag: 'REG Basic4-6' }, { classId: 'b', tag: 'REG JSS1-3' }], number: 'fine' }]);
  });
  it('give each child their own grade', () => {
    const list = buildContacts([{ ...row('1', 'Ada Obi', 'a', 'Mrs Obi', '2348031112222'), grade: 'Basic 4' }, { ...row('2', 'Musa Obi', 'b', '', '2348031112222'), grade: 'JSS3' }], schools, classes);
    expect(list[0].name).toBe('REG Basic4 Ada Obi, REG JSS3 Musa Obi (Mrs Obi)');
  });
  it('also name the class when two classes in the school teach that grade', () => {
    const rooms = [{ id: 'a', name: 'R · Young · Basic 1', school_id: 's' }, { id: 'b', name: 'R · Young · Basic 1-6', school_id: 's' }, { id: 'c', name: 'T · Young · Basic 1', school_id: 't' }];
    const codes = classCodes(rooms), shared = sharedGrades(rooms, codes);
    expect([...shared]).toEqual(['s|Basic1']);
    const name = (classId: string, grade: string) => buildContacts([{ ...row('1', 'Ada Obi', classId, 'Mrs Obi', '2348031112222'), grade }], schools, codes, shared)[0].name;
    expect(name('b', 'Basic 1')).toBe('REG Basic1 Ada Obi (Mrs Obi, class Basic1-6)');
    expect(name('a', 'Basic 1')).toBe('REG Basic1 Ada Obi (Mrs Obi)');
    expect(name('b', 'Basic 4')).toBe('REG Basic4 Ada Obi (Mrs Obi)');
  });
  it('keep the parent of a child who is in no class now', () => {
    const [c] = buildContacts([{ ...row('1', 'Testa Learner', '', 'Mrs Learner', '2348031112222'), grade: 'Basic 6' }], schools, classes);
    expect(c).toMatchObject({ name: 'REG Basic6 Testa Learner (Mrs Learner)', classIds: [], schoolIds: ['s'], tags: [], number: 'fine' });
  });
  it('know what is new, changed and already saved', () => {
    const saved = new Map([['1', { phone: '1', name: 'REG Basic1-3 Ada', class_ids: [] }]]);
    expect(contactState({ phone: '1', name: 'REG Basic4-6 Ada' }, saved)).toEqual({ state: 'changed', was: 'REG Basic1-3 Ada' });
    expect(contactState({ phone: '1', name: 'REG Basic1-3 Ada' }, saved).state).toBe('saved');
    expect(contactState({ phone: '2', name: 'x' }, saved).state).toBe('new');
  });
  it('spot a wrong number', () => {
    expect(numberLooksRight('2348031112222')).toBe(true);
    expect(numberLooksRight('2345031112222')).toBe(false);
    expect(numberLooksRight('23480311122')).toBe(false);
    expect(numberLooksRight('2348012345678')).toBe(false);
    expect(numberLooksRight('447911123456')).toBe(true);
  });
  it('write a file a phone can open', () => {
    const file = contactFile([{ phone: '2348031112222', name: 'REG Basic4 Ada Obi, REG JSS1 Musa\nEND:VCARD' }]);
    expect(file).toContain('TEL;TYPE=CELL:+2348031112222');
    expect(file).toContain('FN:REG Basic4 Ada Obi\\, REG JSS1 Musa END:VCARD\r\n');
    expect(file.match(/^END:VCARD/gm)).toHaveLength(1);
  });
});
