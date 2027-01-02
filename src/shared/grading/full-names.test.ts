import { expect, it } from 'vitest';
import { fullNames } from './full-names';

const student = (id: string, name: string, code: string) => ({ id, name, code });

it('puts the code after a name that more than one of them has, and no other', () => {
  const all = [student('1', 'Ana Ruiz', 'K7QX'), student('2', 'ana ruiz ', 'M2PD'), student('3', 'Ben Test', 'R4TW')];
  const nameOf = fullNames(all);
  expect(all.map(nameOf)).toEqual(['Ana Ruiz (K7QX)', 'ana ruiz  (M2PD)', 'Ben Test']);
});

it('does not count one student who is listed twice', () => {
  const ana = student('1', 'Ana Ruiz', 'K7QX');
  expect(fullNames([ana, ana])(ana)).toBe('Ana Ruiz');
});
