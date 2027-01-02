import { describe, expect, it } from 'vitest';
import { shuffled } from './shuffle';

const roster = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `student-${i}` }));
const ids = (list: { id: string }[]) => list.map((one) => one.id);

describe('the order with names hidden', () => {
  it('is the same each time for one assignment, and another for another', () => {
    const class30 = roster(30);
    expect(ids(shuffled(class30, 'lab'))).toEqual(ids(shuffled(class30, 'lab')));
    expect(ids(shuffled(class30, 'lab'))).not.toEqual(ids(shuffled(class30, 'quiz')));
    expect([...ids(shuffled(class30, 'lab'))].sort()).toEqual([...ids(class30)].sort());
  });

  it('is never that of the roster for two or more', () => {
    for (let n = 2; n <= 5; n++) {
      for (let seed = 0; seed < 500; seed++) expect(ids(shuffled(roster(n), `a${seed}`))).not.toEqual(ids(roster(n)));
    }
    expect(shuffled(roster(1), 'a')).toEqual(roster(1));
    expect(shuffled([], 'a')).toEqual([]);
  });

  it('keeps the others in their order when someone joins', () => {
    const before = ids(shuffled(roster(20), 'lab'));
    expect(ids(shuffled(roster(21), 'lab')).filter((id) => id !== 'student-20')).toEqual(before);
  });

  it('does not change the list it is given', () => {
    const list = roster(10);
    shuffled(list, 'lab');
    expect(list).toEqual(roster(10));
  });
});
