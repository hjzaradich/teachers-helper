import { describe, expect, it } from 'vitest';
import { type CaptureStudent, readCapture } from './read';

const s = (name: string, preferredName = '', className = 'Period 1'): CaptureStudent => ({
  id: `${name}/${className}`,
  name,
  preferredName,
  className,
  practice: false,
});
const students = [s('Jordan Kim'), s('Jordan Kaur'), s('Ana Ruiz'), s('Maximilian Ott', 'Max'), s("Sam O'Neil"), s('Zoë Hart-Lee')];
const tags = ['Lab skills', 'Participation', 'Praise', 'Concern'].map((name) => ({ name }));

const read = (line: string, who = students) => readCapture(line, who, tags);
const options = (line: string, who = students) => {
  const reading = read(line, who).who;
  return reading.kind === 'choose' ? reading.options.map((student) => student.name) : reading;
};
const one = (name: string) => ({ kind: 'one', student: { name } });

describe('readCapture', () => {
  it.each([
    ['ana praise explained osmosis to her table', 'Ana Ruiz', 'Praise', 'Explained osmosis to her table'],
    ['Jordan Kim. Praise. Explained osmosis.', 'Jordan Kim', 'Praise', 'Explained osmosis.'],
    ['ana a bit late', 'Ana Ruiz', null, 'A bit late'],
    ['max lab skills: wore goggles', 'Maximilian Ott', 'Lab skills', 'Wore goggles'],
    ['max lab wore goggles', 'Maximilian Ott', 'Lab skills', 'Wore goggles'],
    ['oneil concern off task', "Sam O'Neil", 'Concern', 'Off task'],
    ['ZOE HART LEE participation', 'Zoë Hart-Lee', 'Participation', ''],
    ['Ruiz, Ana: praise - helped', 'Ana Ruiz', 'Praise', 'Helped'],
    ['maximilian ott praise, "great" question', 'Maximilian Ott', 'Praise', '"great" question'],
    ['o’neil praise', "Sam O'Neil", 'Praise', ''],
    ['hartlee praise  two  spaces', 'Zoë Hart-Lee', 'Praise', 'Two  spaces'],
    ['ana lab: goggles', 'Ana Ruiz', 'Lab skills', 'Goggles'],
    ['ana, 2nd late lab', 'Ana Ruiz', null, '2nd late lab'],
    ['ana praise -2 points', 'Ana Ruiz', 'Praise', '-2 points'],
    ['ana', 'Ana Ruiz', null, ''],
    ['• ana … praise … helped', 'Ana Ruiz', 'Praise', 'Helped'],
  ])('%s', (line, name, tag, text) =>
    expect(read(line)).toMatchObject({ who: one(name), tag: tag && { name: tag }, text, contact: false }),
  );

  it('asks when it could be either', () => {
    expect(options('jordan praise good question')).toEqual(['Jordan Kaur', 'Jordan Kim']);
    expect(options('jordan k praise good')).toEqual(['Jordan Kaur', 'Jordan Kim']);
    expect(read('jordan ki praise good')).toMatchObject({ who: one('Jordan Kim'), text: 'Good' });
    expect(options('jorden praise good')).toEqual(['Jordan Kaur', 'Jordan Kim']);
    expect(read('jorden praise good').text).toBe('Good');
    expect(read('Jordan K., praise good')).toMatchObject({ tag: { name: 'Praise' }, text: 'Good' });
  });

  it('takes part of a last name only when the first words fit more than one', () => {
    expect(read('ana ru praise')).toMatchObject({ who: one('Ana Ruiz'), tag: null, text: 'Ru praise' });
    const one_jordan = [s('Jordan Adams'), s('Ana Ruiz')];
    expect(read('jordan a bit late', one_jordan)).toMatchObject({ who: one('Jordan Adams'), text: 'A bit late' });
  });

  it('does not take a tag for part of a last name', () => {
    const who = [s('Jordan Labelle'), s('Jordan Kim')];
    expect(options('jordan lab wore goggles', who)).toEqual(['Jordan Kim', 'Jordan Labelle']);
  });

  it('gives at most three, the first by name', () => {
    const who = ['Sam Young', 'Sam Diaz', 'Sam Wu', 'Sam Bell'].map((name) => s(name));
    expect(options('sam praise', who)).toEqual(['Sam Bell', 'Sam Diaz', 'Sam Wu']);
    expect(options('samm praise', who)).toEqual(['Sam Bell', 'Sam Diaz', 'Sam Wu']);
  });

  it('says when more fit than it offers', () => {
    const who = ['Sam Young', 'Sam Diaz', 'Sam Wu', 'Sam Bell'].map((name) => s(name));
    expect(read('sam praise', who).who).toMatchObject({ kind: 'choose', more: true });
    expect(read('samm praise', who).who).toMatchObject({ kind: 'choose', more: true });
    expect(read('sam praise', who.slice(1)).who).toMatchObject({ kind: 'choose', more: false });
  });

  it.each([
    ['jordan praise good', 'jordan'],
    ['  Jordan K., praise good', '  Jordan K.'],
    ['ana', 'ana'],
    ['Ruiz, Ana: praise', 'Ruiz, Ana'],
    ['buy agar', ''],
  ])('says which part of the line is the name: %s', (line, named) => expect(read(line).named).toBe(named));

  it('asks between two with the very same name', () => {
    expect(options('ana ruiz praise', [s('Ana Ruiz'), s('Ana Ruiz', '', 'Period 2')])).toEqual(['Ana Ruiz', 'Ana Ruiz']);
  });

  it('knows middle names, surnames of several words and Jr.', () => {
    const who = [s('Ana Lucía Ruiz'), s('Maria de la Cruz'), s('Sam Lee Jr.')];
    for (const line of ['ana lucia ruiz praise', 'ana ruiz praise', 'ruiz ana praise']) {
      expect(read(line, who), line).toMatchObject({ who: one('Ana Lucía Ruiz'), tag: { name: 'Praise' } });
    }
    expect(read('de la cruz praise', who)).toMatchObject({ who: one('Maria de la Cruz'), tag: { name: 'Praise' } });
    expect(read('sam lee jr. praise', who)).toMatchObject({ who: one('Sam Lee Jr.'), tag: { name: 'Praise' } });
  });

  it('only asks about a near miss, even with one student near', () => {
    for (const line of ['maxx praise', 'maxi praise', 'maxmilian praise', 'maximillian praise', 'maxiimlian praise', 'maxinilian praise']) {
      expect(options(line), line).toEqual(['Maximilian Ott']);
    }
  });

  it('narrows a near miss by the last name, and still asks', () => {
    expect(read('Jorden K. praise good')).toMatchObject({ who: { kind: 'choose' }, tag: { name: 'Praise' }, text: 'Good' });
    expect(options('jorden k praise')).toEqual(['Jordan Kaur', 'Jordan Kim']);
    for (const line of ['jorden kim praise good', 'jorden ki praise good']) {
      expect(options(line), line).toEqual(['Jordan Kim']);
      expect(read(line), line).toMatchObject({ tag: { name: 'Praise' }, text: 'Good' });
    }
    expect(read('maxx ott praise')).toMatchObject({ who: { kind: 'choose' }, tag: { name: 'Praise' }, text: '' });
    const who = [s('Jordan Hart-Lee'), s('Jordan Ana Cruz'), s('Jordan Adams')];
    expect(options('jorden hart lee praise', who)).toEqual(['Jordan Hart-Lee']);
    expect(options('jorden ana cr praise', who)).toEqual(['Jordan Ana Cruz']);
    expect(read('jorden ana cr praise', who).text).toBe('');
    expect(options('jorden a bit late', who)).toHaveLength(3);
    expect(read('jorden a bit late', who).text).toBe('A bit late');
    expect(options('Jorden A. was late', who)).toEqual(['Jordan Adams']);
    expect(read('Jorden A. was late', who).text).toBe('Was late');
  });

  it('never takes a lone a or i without a dot for an initial', () => {
    const who = [s('Jordan Kim'), s('Jordan Adams'), s('Jordan Ito')];
    for (const [line, text] of [['jordan a bit late', 'A bit late'], ['jordan i think so', 'I think so']] as const) {
      expect(options(line, who), line).toEqual(['Jordan Adams', 'Jordan Ito', 'Jordan Kim']);
      expect(read(line, who).text, line).toBe(text);
    }
    expect(read('Jordan A. was late', who)).toMatchObject({ who: one('Jordan Adams'), text: 'Was late' });
    expect(read('Jordan I., praise', who)).toMatchObject({ who: one('Jordan Ito'), tag: { name: 'Praise' } });
    expect(options('jordan ad was late', who)).toHaveLength(3);
    expect(read('jordan ad was late', who).text).toBe('Ad was late');
  });

  const jordans = (...lasts: string[]) => lasts.map((last) => s(`Jordan ${last}`));

  it.each([
    ['jordan ki praise good', 'Kim', 'Good'],
    ['jordan k explained it', 'Kim', 'Explained it'],
    ['jordan ki', 'Kim', ''],
    ['jordan ki, explained it', 'Kim', 'Explained it'],
    ['jordan ki - explained it', 'Kim', 'Explained it'],
    ['jordan ki. explained it', 'Kim', 'Explained it'],
    ['jordan ki contact phoned', 'Kim', 'Phoned'],
    ['Jordan Is. was late', 'Isaacs', 'Was late'],
    ['jordan isaacs is late', 'Isaacs', 'Is late'],
  ])('settles on one: %s', (line, last, text) => {
    expect(read(line, jordans('Kim', 'Isaacs'))).toMatchObject({ who: one(`Jordan ${last}`), text });
  });

  it.each([
    ['jordan is late', 'Isaacs', 'Is late'],
    ['jordan so happy', 'Song', 'So happy'],
    ['jordan in lab late', 'Ingram', 'In lab late'],
    ['jordan was late', 'Washington', 'Was late'],
    ['jordan an excellent lab', 'Anders', 'An excellent lab'],
    ['jordan is', 'Isaacs', 'Is'],
    ['jordan ki explained it', 'Kimura', 'Ki explained it'],
    ['jordan so happy', 'So', 'So happy'],
    ['jordan so, praise', 'So', 'So, praise'],
  ])('asks, and keeps the words: %s (%s)', (line, last, text) => {
    expect(options(line, jordans('Kim', last))).toEqual(['Jordan Kim', `Jordan ${last}`].sort());
    expect(read(line, jordans('Kim', last)).text).toBe(text);
  });

  it('takes a short last name when it is dotted, or the only one there', () => {
    expect(read('Jordan So. praise', jordans('Kim', 'So'))).toMatchObject({ who: one('Jordan So'), text: '' });
    expect(read('jordan so praise', jordans('So'))).toMatchObject({ who: one('Jordan So'), tag: { name: 'Praise' } });
    const twice = [s('Jordan So'), s('Jordan So', '', 'Period 2')];
    expect(read('jordan so praise', twice)).toMatchObject({ who: { kind: 'choose' }, tag: { name: 'Praise' } });
  });

  it('asks when the next word points away from the only one', () => {
    for (const line of ['Jordan S. praise good', 'jordan s praise good', 'Jordan A. praise good']) {
      expect(options(line, jordans('Kim')), line).toEqual(['Jordan Kim']);
      expect(read(line, jordans('Kim')), line).toMatchObject({ tag: { name: 'Praise' }, text: 'Good' });
    }
    expect(options('cher b. praise', [s('Cher')])).toEqual(['Cher']);
    for (const line of ['jordan a bit late', 'jordan i think', 'jordan k praise', 'jordan 5 minutes late']) {
      expect(read(line, jordans('Kim')).who, line).toMatchObject(one('Jordan Kim'));
    }
    expect(read('jordan b+ on the quiz', jordans('Kim'))).toMatchObject({ who: one('Jordan Kim'), text: 'B+ on the quiz' });
    expect(read('kim s praise', jordans('Kim')).who).toMatchObject(one('Jordan Kim'));
  });

  it('asks when the next word is the last name of someone with a near first name', () => {
    const who = [s('Jorden Smith'), s('Jordan Kim'), s('Jordan Lee')];
    for (const line of ['jorden k praise', 'jorden kim praise', 'Jorden K. praise']) {
      expect(options(line, who), line).toEqual(['Jorden Smith', 'Jordan Kim']);
      expect(read(line, who), line).toMatchObject({ tag: { name: 'Praise' }, text: '' });
    }
    // The initial fits the exact one, and the near one too.
    expect(options('jorden s praise', [s('Jorden Smith'), s('Jordan Sato')])).toEqual(['Jorden Smith', 'Jordan Sato']);
    expect(read('jorden smith praise', who).who).toMatchObject(one('Jorden Smith'));
    expect(read('jorden so happy', [s('Jorden Smith'), s('Jordan So')])).toMatchObject({
      who: one('Jorden Smith'),
      text: 'So happy',
    });
  });

  it('takes a fitting initial as part of the only name', () => {
    for (const line of ['Jordan K. praise good', 'jordan k praise good', 'Jordan K., praise good']) {
      expect(read(line, jordans('Kim')), line).toMatchObject({ who: one('Jordan Kim'), tag: { name: 'Praise' }, text: 'Good' });
    }
    expect(read('Jordan I. praise', jordans('Ito'))).toMatchObject({ who: one('Jordan Ito'), tag: { name: 'Praise' }, text: '' });
    expect(read('jordan i think so', jordans('Ito'))).toMatchObject({ who: one('Jordan Ito'), text: 'I think so' });
    expect(read('ana lucia r. praise', [s('Ana Lucía Ruiz')])).toMatchObject({ tag: { name: 'Praise' }, text: '' });
  });

  it('leaves a wrong initial out of the text after a near miss', () => {
    for (const line of ['Jorden S. praise good', 'jorden s praise good', 'Jorden A. praise good']) {
      expect(options(line, jordans('Kim')), line).toEqual(['Jordan Kim']);
      expect(read(line, jordans('Kim')), line).toMatchObject({ tag: { name: 'Praise' }, text: 'Good' });
    }
    expect(options('jorden s praise', jordans('Kim', 'Kaur'))).toEqual(['Jordan Kaur', 'Jordan Kim']);
    expect(read('jorden s praise', jordans('Kim', 'Kaur'))).toMatchObject({ tag: { name: 'Praise' }, text: '' });
    for (const [line, text] of [['jorden a bit late', 'A bit late'], ['jorden i think', 'I think'], ['jorden 5 late', '5 late']] as const) {
      expect(read(line, jordans('Kim')), line).toMatchObject({ who: { kind: 'choose' }, text });
    }
  });

  it('finds a first name of two words written as one', () => {
    for (const who of [[s('Mary Jane Watson')], [s('Mary Jane')], [s('Mary Watson', 'Mary Jane')]]) {
      expect(read('maryjane praise', who), who[0]!.name).toMatchObject({ who: { kind: 'one' }, tag: { name: 'Praise' } });
    }
  });

  it.each(['w/ partner today', 'b+ on the quiz', 'c- on the test', 'a+ work', 'b/c of the bus', 'k? not sure', 'w- help', 'w/o goggles'])(
    'does not take shorthand for an initial: %s',
    (rest) => {
      const text = rest[0]!.toUpperCase() + rest.slice(1);
      const who = jordans('Kim', 'Washington', 'Brown', 'Chen', 'Adams', 'Wo');
      expect(read(`jordan ${rest}`, who)).toMatchObject({ who: { kind: 'choose' }, text });
      expect(read(`jorden ${rest}`, who)).toMatchObject({ who: { kind: 'choose' }, text });
      const two = jordans('Brown', 'Chen');
      expect(options(`jordan ${rest}`, two)).toEqual(['Jordan Brown', 'Jordan Chen']);
      expect(read(`jordan ${rest}`, jordans('Brown'))).toMatchObject({ who: one('Jordan Brown'), text });
      expect(read(`jorden ${rest}`, jordans('Washington'))).toMatchObject({ who: { kind: 'choose' }, text });
    },
  );

  it('asks when a short first name and the next word fit someone else', () => {
    const who = [s('Ana Ruiz'), s('Anna Kim')];
    expect(options('ana kim was late', who)).toEqual(['Ana Ruiz', 'Anna Kim']);
    expect(read('ana kim was late', who).text).toBe('Was late');
    expect(options('ann kim was late', who)).toEqual(['Anna Kim']);
    expect(read('ask kim about roster', [s('Ash Kim')]).text).toBe('ask kim about roster');
    expect(options('ana kim praise', [...who, s('Ana Lopez'), s('Ana Diaz')])).toEqual(['Anna Kim', 'Ana Diaz', 'Ana Lopez']);
    expect(options('sam lee praise', [s('Sam Ott'), s('Samuel Lee')])).toEqual(['Sam Ott', 'Samuel Lee']);
    // Without that last name, short names are as before.
    expect(read('ana was late', who)).toMatchObject({ who: one('Ana Ruiz'), text: 'Was late' });
    expect(read('ana r. praise', who).who).toMatchObject(one('Ana Ruiz'));
    expect(read('ann was late', who).who).toEqual({ kind: 'none' });
    expect(read('ana so happy', [s('Ana Ruiz'), s('Anna So')])).toMatchObject({ who: one('Ana Ruiz'), text: 'So happy' });
  });

  it.each([
    ['got', 'Gottlieb'], ['off', 'Offerman'], ['out', 'Outlaw'], ['up', 'Upton'], ['too', 'Toomey'], ['very', 'Veryard'],
    ['just', 'Justice'], ['now', 'Nowak'], ['all', 'Allen'], ['her', 'Herrera'], ['him', 'Himes'], ['ok', 'Okafor'],
  ])('does not take the word %s for the start of %s', (word, last) => {
    for (const line of [`jordan ${word} praise`, `jordan ${word}`, `jordan ${word}, then left`]) {
      expect(options(line, jordans('Kim', last)), line).toHaveLength(2);
      expect(read(line, jordans('Kim', last)).text.toLowerCase(), line).toContain(word);
    }
  });

  it('keeps u and r when they are words', () => {
    const who = jordans('Kim', 'Underwood', 'Rivera');
    for (const [line, text] of [['jorden u did great', 'U did great'], ['jorden r u ok', 'R u ok'], ['jordan u did great', 'U did great']] as const) {
      expect(options(line, who), line).toHaveLength(3);
      expect(read(line, who).text, line).toBe(text);
    }
    expect(read('jorden u did great', jordans('Kim'))).toMatchObject({ who: { kind: 'choose' }, text: 'U did great' });
    expect(read('jordan u did great', jordans('Underwood'))).toMatchObject({ text: 'U did great' });
    expect(options('jorden r praise', who)).toHaveLength(3);
    expect(read('jorden U. praise', who)).toMatchObject({ who: { kind: 'choose' }, tag: { name: 'Praise' }, text: '' });
    expect(options('jorden U. praise', who)).toEqual(['Jordan Underwood']);
    expect(read('jordan r praise', who)).toMatchObject({ who: one('Jordan Rivera'), tag: { name: 'Praise' } });
  });

  it('leaves a part in brackets out of the name', () => {
    expect(read('jordan kim praise', [s('Jordan Kim (Jordy)')])).toMatchObject({ who: { kind: 'one' }, text: '' });
  });

  it('does not guess from a short word or a far one', () => {
    for (const line of ['anx praise', 'jrodna praise', 'rui praise']) {
      expect(read(line).who, line).toEqual({ kind: 'none' });
    }
  });

  it('does not see a student in an ordinary sentence', () => {
    for (const line of ['an idea for Friday', 'Order yeast', 'ask office about roster', '', '  - ', 'praise for ana']) {
      expect(read(line)).toEqual({ who: { kind: 'none' }, tag: null, contact: false, text: line, named: '' });
    }
  });

  it('knows a family contact', () => {
    expect(read('ana contact emailed about the lab makeup')).toMatchObject({
      contact: true,
      tag: null,
      text: 'Emailed about the lab makeup',
    });
    expect(read('ana contact: phoned')).toMatchObject({ contact: true, text: 'Phoned' });
  });

  it('takes a first word only when it fits one tag', () => {
    const lab = [{ name: 'Lab skills' }, { name: 'Lab safety' }];
    expect(readCapture('ana lab goggles', students, lab)).toMatchObject({ tag: null, text: 'Lab goggles' });
    expect(readCapture('ana lab safety goggles', students, lab)).toMatchObject({ tag: lab[1], text: 'Goggles' });
    expect(readCapture('ana lab goggles', students, [...lab, { name: 'Lab' }])).toMatchObject({ tag: { name: 'Lab' } });
  });
});
