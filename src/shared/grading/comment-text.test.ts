import { describe, expect, it } from 'vitest';
import type { BankComment } from '../contract/grading';
import { fillName, findComments, otherNameIn, retype, takeNameOut, withheld } from './comment-text';

const max = { name: 'Maximilian Ott', preferredName: 'Max' };
const student = (name: string, preferredName = '') => ({ name, preferredName });

describe('the name in a comment', () => {
  it('puts the name in and takes it out again', () => {
    expect(fillName('{name}, your graph is clear.', max)).toBe('Max, your graph is clear.');
    expect(fillName('{name} and {name}', student('Ada Test'))).toBe('Ada and Ada');
    expect(takeNameOut("Max, Max's graph is at its maximum. Maximilian Ott!", max)).toBe(
      "{name}, {name}'s graph is at its maximum. {name}!",
    );
  });

  it('leaves a name with a dollar sign or a brace alone', () => {
    expect(fillName('{name}!', student('$& {name}'))).toBe('$&!');
    expect(takeNameOut('$&, and {name}.', student('$& (x'))).toBe('{name}, and {name}.');
  });

  it('takes whole words only, with apostrophes, hyphens and accents', () => {
    expect(takeNameOut('Neil and O’Neil’s and O\'Neil.', student("Sam O'Neil", 'Neil'))).toBe(
      '{name} and O’Neil’s and O\'Neil.',
    );
    expect(takeNameOut("O'Neil Park, O’Neil", student('O’Neil Park'))).toBe('{name}, {name}');
    expect(takeNameOut('Anne and Anne-Marie.', student('Anne Poe'))).toBe('{name} and Anne-Marie.');
    expect(takeNameOut('‘Anne-Marie’ did.', student('Anne-Marie Poe'))).toBe('‘{name}’ did.');
    // Composed and decomposed are the same name, and what is around it is not touched.
    expect(takeNameOut('Cafe\u0301: Rene\u0301e’s café.', student('Renée Roy'))).toBe('Cafe\u0301: {name}’s café.');
    expect(takeNameOut('José', student('Jose Gil'))).toBe('José');
  });

  it('minds the case of a single name, but not of a full one', () => {
    expect(takeNameOut('Will, you will see. will hart', student('Will Hart'))).toBe('{name}, you will see. {name}');
  });

  it('takes the preferred name with the surname as the full name', () => {
    expect(takeNameOut('Max Ott did it.', max)).toBe('{name} did it.');
  });

  it('is not left with a surname by a suffix or a nickname in brackets', () => {
    expect(takeNameOut('Sam Lee, then Sam Lee Jr. again.', student('Sam Lee Jr.'))).toBe('{name}, then {name} again.');
    expect(takeNameOut('Jordan Lee and Jordy Lee.', student('Jordan (Jordy) Lee', 'Jordy'))).toBe('{name} and {name}.');
    expect(fillName('{name}', student('(Jordy) Jordan Lee'))).toBe('Jordan');
    expect(otherNameIn('Ana Lopez helped.', student('Ana Ruiz'), [student('Ana Lopez III')])).toBe('Ana Lopez');
  });
});

describe('another student in a comment', () => {
  const others = [student('Ana Lopez'), student('Grace Kim', 'Gigi'), student('Max Weber')];
  const named = (text: string, me = max) => otherNameIn(text, me, others);

  it('is found by full, preferred or first name', () => {
    expect(named('Work with Ana on it.')).toBe('Ana');
    expect(named("Gigi's table")).toBe('Gigi');
    expect(named('as ana lopez did')).toBe('ana lopez');
    expect(named('With grace and may be.')).toBeNull();
    expect(named('No one here.')).toBeNull();
  });

  it('counts a shared name as this student’s, but not another’s full name', () => {
    expect(named('Max, well done.')).toBeNull();
    expect(named('Max Weber did this.')).toBe('Max Weber');
    expect(named('Ana Lopez helped.', student('Ana Ruiz'))).toBe('Ana Lopez');
    expect(named('Mary Ann Lopez.', student('Mary Ann Lopez'))).toBeNull();
  });
});

describe('finding comments', () => {
  const comment = (id: string, over: Partial<BankComment>): BankComment => ({
    id, kind: 'praise', topic: 'Graph', text: '', unit: '', draft: false, ...over,
  });
  const bank = [
    comment('a', { topic: 'Evidence', text: 'Your graph supports it.', unit: 'Enzymes' }),
    comment('b', { kind: 'next-step', text: 'Label the axes.' }),
    comment('c', { kind: 'misconception', topic: 'Units', text: 'Écrire the units.' }),
  ];
  const ids = (query: string) => findComments(bank, query).map(({ id }) => id);

  it('wants every word, in the text, topic, kind or unit, and puts topic matches first', () => {
    expect(ids('')).toEqual(['a', 'b', 'c']);
    expect(ids('graph')).toEqual(['b', 'a']);
    expect(ids('GRAPH enzymes')).toEqual(['a']);
    expect(ids('next step axes')).toEqual(['b']);
    expect(ids('misconception')).toEqual(['c']);
    expect(ids('ecrire')).toEqual(['c']);
    expect(ids('graph zebra')).toEqual([]);
  });
});

describe('typing over a comment with the name out', () => {
  const full = 'Maximilian Ott, see me. Max’s graph, {name}.';
  const shown = takeNameOut(full, max);

  it('leaves what she has not changed as it was', () => {
    expect(retype(full, shown, max)).toBe(full);
    expect(retype(full, `${shown} Good`, max)).toBe(`${full} Good`);
    expect(retype(full, `Oh, ${shown}`, max)).toBe(`Oh, ${full}`);
    expect(retype(full, shown.replace('see me', 'come by'), max)).toBe(full.replace('see me', 'come by'));
    expect(retype('', '', max)).toBe('');
  });

  it('puts the name in for what she types', () => {
    expect(retype('Good', 'Good, {name}.', max)).toBe('Good, Max.');
    expect(retype(full, `${shown} {name}`, max)).toBe(`${full} Max`);
  });

  it('drops a name that she takes out or breaks', () => {
    expect(retype('Max Ott did it.', ' did it.', max)).toBe(' did it.');
    expect(retype('Max did it.', '{nam did it.', max)).toBe('{nam did it.');
  });
});

describe('a comment that cannot be shown with names hidden', () => {
  const others = [student('Ana de la Cruz'), student('Grace Kim', 'Gigi')];
  const why = (text: string) => withheld(text, max, others);

  it('names a classmate', () => {
    expect(why('Max, ask Gigi.')).toBe('This comment names a classmate. Show names to read it.');
  });

  it('holds a last name, of this student or another', () => {
    const last = 'This comment holds a last name. Show names to read it.';
    for (const text of ['Ott, see me.', 'As Cruz did.', 'Kim’s table']) expect(why(text)).toBe(last);
  });

  it('holds one part of a last name, or a middle name, but not a particle', () => {
    const last = 'This comment holds a last name. Show names to read it.';
    const luis = student('Luis Garcia Lopez');
    const classmates = [student('Mary Beth Ortiz'), student('Jo van der Berg'), student('Kai Smith-Jones')];
    const of = (text: string) => withheld(text, luis, classmates);
    for (const text of ['Garcia, see me.', 'Lopez too.', 'As Beth said.', 'Ask Berg.', 'Jones helped.', 'Smith did.']) {
      expect(of(text)).toBe(last);
    }
    expect(of('A van der Waals force, de novo.')).toBeNull();
    expect(of('A garcia plant.')).toBeNull();
  });

  it('is shown otherwise', () => {
    for (const text of ['Max, well done.', 'Maximilian Ott, {name}!', 'The graph is clear.']) expect(why(text)).toBeNull();
  });
});
