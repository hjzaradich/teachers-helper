import { describe, expect, it } from 'vitest';
import { plainName, readPastedNames, shownNames, sortNameOf } from './names';

const s = (id: string, name: string, preferredName = '') => ({ id, name, preferredName });
const shown = (...students: ReturnType<typeof s>[]) => [...shownNames(students).values()];

describe('readPastedNames', () => {
  it.each([
    ['Jordan Kim\n\n  Ana Ruiz  ', ['Jordan Kim', 'Ana Ruiz']],
    ['Kim, Jordan\r\nO’Neil, Sam', ['Jordan Kim', 'Sam O’Neil']],
    ['1. Jordan Kim\n2) Ana Ruiz\n• Li Wei', ['Jordan Kim', 'Ana Ruiz', 'Li Wei']],
    ['Last name\tFirst name\tID\nKim\tJordan\t0012', ['Jordan Kim']],
    ['0012\tJordan Kim\t9', ['Jordan Kim']],
  ])('reads %j', (text, names) => expect(readPastedNames(text).names.map((n) => n.name)).toEqual(names));

  it.each([
    ['First name\tLast name\nJordan\tKim\nCher\t', ['Jordan Kim', 'Cher']],
    ['ID\tLast Name\tFirst Name\n7\tde la Cruz\tMaria', ['Maria de la Cruz']],
    ['Student ID\tStudent name\nS0012\tJordan Kim', ['Jordan Kim']],
    ['Name\rJordan Kim\rAna Ruiz', ['Jordan Kim', 'Ana Ruiz']],
    ['12) Jordan  Kim\n- Ana Ruiz\n•\tLi Wei\n3.\tSam Lee\n---\n42', ['Jordan Kim', 'Ana Ruiz', 'Li Wei', 'Sam Lee']],
    ['Kim,\nLee Jr., Sam\nSam Ott, Jr.\nOtt, Max, III', ['Kim', 'Sam Lee Jr.', 'Sam Ott Jr.', 'Max Ott III']],
    ['', []],
    ['Student Name, Grade\nJordan Kim, 10\n"Ruiz, Ana",11\nLee, Sam, 9', ['Jordan Kim', 'Ana Ruiz', 'Sam Lee']],
    ['Last Name, First Name, Grade\nKim, Jordan, 10', ['Jordan Kim']],
    ['Last, First\nKim, Jordan', ['Jordan Kim']],
    ['Student Last Name\tStudent First Name\nKim\tJordan', ['Jordan Kim']],
    ['"Kim, Jordan"\n“Ana Ruiz”\n\'Li Wei\'\n‘Sam Lee’', ['Jordan Kim', 'Ana Ruiz', 'Li Wei', 'Sam Lee']],
    ['7\t"Jordan Kim"', ['Jordan Kim']],
    ['Jordan “JJ” Kim', ['Jordan “JJ” Kim']],
    ['Student Name, Grade\nLee, Sam\nCher, 9\nKim, 10th', ['Sam Lee', 'Cher', 'Kim']],
    // A row with a cell too many has a comma in the name, even after two words.
    ['Student Name, Grade\nGarcia Lopez, Ana, 9\n"Ruiz Soto", Li, 9', ['Ana Garcia Lopez', 'Ruiz Soto']],
    // Read wrongly, and accepted: nothing is lost, and she sees the list before saving.
    ['Name, Team\nJordan Kim, Red, A\nAna Ruiz, Blue', ['Red Jordan Kim', 'Ana Ruiz']],
    ['Name, Grade\nde la Cruz, Maria, 9\nLee Jr., Sam\nSam Ott, Jr., 9', ['Maria de la Cruz', 'Sam Lee Jr.', 'Sam Ott Jr.']],
    ['ID, Name, Grade\n7, Lee, Sam\n8, "Cher", Senior', ['Sam Lee', 'Cher']],
    ['Name\nGarcia Lopez, Ana', ['Ana Garcia Lopez']],
  ])('also reads %j', (text, names) => expect(readPastedNames(text).names.map((n) => n.name)).toEqual(names));

  it('keeps the last name she gave for sorting', () => {
    expect(readPastedNames('de la Cruz, Maria\nAna Lucía Ruiz').names.map((n) => n.sortName)).toEqual([
      'de la Cruz, Maria',
      'Ruiz, Ana Lucía',
    ]);
  });

  it('cuts a name at 100 characters', () => {
    const [long] = readPastedNames(`Ana ${'x'.repeat(200)}`).names;
    expect(long!.name).toHaveLength(100);
    expect(long!.sortName).toBe(`${'x'.repeat(96)}, Ana`);
  });

  it('keeps two students with one name, and says so', () => {
    expect(readPastedNames('Ana Ruiz\nana ruiz')).toMatchObject({ names: [{}, {}], repeated: ['Ana Ruiz'] });
    expect(readPastedNames('Zoë Lee\nZoe Lee\nZoe Lee\nAna Ruiz').repeated).toEqual(['Zoë Lee']);
  });
});

it('sorts by last name', () => {
  expect(sortNameOf('Ana Lucía Ruiz')).toBe('Ruiz, Ana Lucía');
  expect(sortNameOf('Cher')).toBe('Cher');
  expect(sortNameOf('  Sam  Lee Jr. ')).toBe('Lee Jr., Sam');
});

it('does not sort by a part in brackets', () => {
  expect(sortNameOf('Jordan Kim (Jordy)')).toBe('Kim, Jordan');
  expect(readPastedNames('Jordan Kim (Jordy)\nRuiz (she/her), Ana [new]').names).toEqual([
    { name: 'Jordan Kim (Jordy)', sortName: 'Kim, Jordan' },
    { name: 'Ana [new] Ruiz (she/her)', sortName: 'Ruiz, Ana' },
  ]);
});

it('makes a name plain', () => {
  expect(plainName('  Zoë   O’NEIL\t')).toBe("zoe o'neil");
});

describe('shownNames', () => {
  it('shows as little as tells them apart', () => {
    expect(
      shown(
        s('1', 'Jordan Kim'),
        s('2', 'Jordan King'),
        s('3', 'Maximilian Ott', 'Max'),
        s('4', 'Ana Ruiz'),
        s('5', 'Ana Ruiz'),
      ),
    ).toEqual(['Jordan Kim', 'Jordan Kin.', 'Max', 'Ana R. 1', 'Ana R. 2']);
  });

  it('is keyed by id, and uses the first word', () => {
    expect([...shownNames([s('a', 'Ana Lucía Ruiz'), s('b', 'Li Wei')])]).toEqual([
      ['a', 'Ana'],
      ['b', 'Li'],
    ]);
  });

  it('handles accents, apostrophes and missing last names', () => {
    expect(shown(s('1', 'Zoë Hart'), s('2', 'Zoe Hall'))).toEqual(['Zoë Har.', 'Zoe Hal.']);
    expect(shown(s('1', "Sam O'Neil"), s('2', 'Sam Oakes'))).toEqual(["Sam O'N.", 'Sam Oa.']);
    expect(shown(s('1', 'Ana'), s('2', 'Ana Ruiz'))).toEqual(['Ana', 'Ana R.']);
    expect(shown(s('1', 'Cher'), s('2', 'Cher'))).toEqual(['Cher 1', 'Cher 2']);
    expect(shown(s('1', 'Ana Ruiz'), s('2', 'Ana Ruiz'), s('3', 'Ana Rey'))).toEqual(['Ana Ru. 1', 'Ana Ru. 2', 'Ana Re.']);
  });

  it('never shows two alike, even when a preferred name looks like a cut one', () => {
    const all = shown(s('1', 'Ana Ruiz'), s('2', 'Ana Ott'), s('3', 'Anabel Diaz', 'Ana R.'));
    expect(new Set(all).size).toBe(3);
  });
});
