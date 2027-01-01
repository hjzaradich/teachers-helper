import { beforeEach, describe, expect, it } from 'vitest';
import { makeGroups, type GroupSize, type Member } from './groups';
import { seededRandom } from './test-random';

type Options = Parameters<typeof makeGroups>[0];
// Seeded afresh for each test, so a test does not depend on those before it.
let seeded: () => number;
beforeEach(() => {
  seeded = seededRandom(1);
});
const make = (o: Partial<Options> & { ids: string[] }) =>
  makeGroups({ size: fours, keepApart: [], last: [], roles: [], random: seeded, ...o });

const ids = (n: number) => Array.from({ length: n }, (_, i) => `s${i}`);
const fours: GroupSize = { by: 'size', size: 4 };
const roles = ['Materials', 'Recorder', 'Timekeeper', 'Reporter'];
const eightPairs: [string, string][] = [
  ['s0', 's1'], ['s0', 's2'], ['s0', 's3'], ['s4', 's5'],
  ['s6', 's7'], ['s8', 's9'], ['s10', 's11'], ['s12', 's0'],
];

type Groups = { members: Member[] };

/** The members of each group, in group order. */
function grouped({ members }: Groups): Member[][] {
  const numbers = [...new Set(members.map((m) => m.group))].sort((a, b) => a - b);
  return numbers.map((group) => members.filter((m) => m.group === group));
}
const groupSizes = (made: Groups) => grouped(made).map((group) => group.length);

const pairsOf = (made: Groups) =>
  grouped(made).flatMap((group) =>
    group.flatMap((a, i) => group.slice(i + 1).map((b) => [a.studentId, b.studentId].sort().join('+'))),
  );
const pairsInBoth = (a: Groups, b: Groups) => {
  const before = new Set(pairsOf(a));
  return pairsOf(b).filter((pair) => before.has(pair)).length;
};
const sameRoleTwice = (a: Groups, b: Groups) => {
  const before = new Map(a.members.map((m) => [m.studentId, m.role]));
  return b.members.filter((m) => m.role !== null && before.get(m.studentId) === m.role).length;
};

it.each([
  [29, { by: 'size', size: 4 }, [5, 4, 4, 4, 4, 4, 4]],
  [30, { by: 'size', size: 4 }, [4, 4, 4, 4, 4, 4, 3, 3]],
  [29, { by: 'count', count: 6 }, [5, 5, 5, 5, 5, 4]],
  [3, { by: 'size', size: 4 }, [3]],
  [2, { by: 'count', count: 5 }, [1, 1]],
  [1, { by: 'size', size: 4 }, [1]],
  [5, { by: 'count', count: 0 }, [5]],
  [3, { by: 'size', size: 0 }, [1, 1, 1]],
] as const)('%i students, %j', (n, size, sizes) => {
  expect(groupSizes(make({ ids: ids(n), size }))).toEqual(sizes);
});

it('puts every student in one group, numbered from 1', () => {
  const made = make({ ids: ids(29) });
  expect(made.members.map((m) => m.studentId).sort()).toEqual(ids(29).sort());
  expect([...new Set(made.members.map((m) => m.group))]).toEqual([1, 2, 3, 4, 5, 6, 7]);
});

it('makes nothing of an empty class', () => {
  expect(make({ ids: [] })).toEqual({ members: [], brokenPairs: [] });
  expect(make({ ids: [], size: { by: 'count', count: 3 } })).toEqual({ members: [], brokenPairs: [] });
});

it('puts a student listed twice in one group only', () => {
  expect(make({ ids: ['a', 'a', 'b'] }).members).toHaveLength(2);
});

it('gives the same groups for the same random numbers', () => {
  const once = () => make({ ids: ids(20), roles, random: seededRandom(7) });
  expect(once()).toEqual(once());
});

describe('keep-apart pairs', () => {
  it('keeps pairs apart on every one of 200 tries', () => {
    for (let i = 0; i < 200; i++) {
      const made = make({ ids: ids(28), size: fours, keepApart: eightPairs });
      expect(made.brokenPairs).toEqual([]);
      const together = new Set(pairsOf(made));
      expect(eightPairs.filter((pair) => together.has([...pair].sort().join('+')))).toEqual([]);
    }
  });

  it('says which pair could not be kept apart', () => {
    const made = make({
      ids: ['a', 'b', 'c'],
      size: { by: 'count', count: 2 },
      keepApart: [['a', 'b'], ['b', 'c'], ['a', 'c']],
    });
    expect(made.brokenPairs).toHaveLength(1);
    expect(pairsOf(made)).toEqual([[...made.brokenPairs[0]!].sort().join('+')]);
  });

  it('ignores a pair naming someone who is not here, or one student twice', () => {
    const made = make({
      ids: ['a', 'b'],
      size: { by: 'count', count: 1 },
      keepApart: [['a', 'gone'], ['gone', 'other'], ['b', 'b']],
    });
    expect(made.brokenPairs).toEqual([]);
    expect(made.members).toHaveLength(2);
  });

  it('counts a pair given twice or reversed once', () => {
    const made = make({
      ids: ['a', 'b'],
      size: { by: 'count', count: 1 },
      keepApart: [['b', 'a'], ['a', 'b'], ['b', 'a']],
    });
    expect(made.brokenPairs).toEqual([['b', 'a']]);
  });

  it('keeps apart before it avoids a repeat', () => {
    const last: Member[] = [
      { studentId: 'a', group: 1, role: null },
      { studentId: 'c', group: 1, role: null },
      { studentId: 'b', group: 2, role: null },
      { studentId: 'd', group: 2, role: null },
    ];
    // a may not sit with b or d, so a and c sit together again.
    const made = make({
      ids: ['a', 'b', 'c', 'd'],
      size: { by: 'count', count: 2 },
      keepApart: [['a', 'b'], ['a', 'd']],
      last,
    });
    expect(made.brokenPairs).toEqual([]);
    expect(pairsOf(made).sort()).toEqual(['a+c', 'b+d']);
  });

  it('keeps five apart in five groups of a full class', () => {
    const five = ids(5);
    const pairs = five.flatMap((a, i) => five.slice(i + 1).map((b): [string, string] => [a, b]));
    for (let i = 0; i < 50; i++) {
      expect(make({ ids: ids(36), size: { by: 'count', count: 5 }, keepApart: pairs }).brokenPairs).toEqual([]);
    }
  });
});

describe('the last grouping and roles', () => {
  it('does not repeat the last grouping, and hands the roles on', () => {
    const first = make({ ids: ids(28), size: fours, roles });
    const second = make({ ids: ids(28), size: fours, roles, last: first.members });
    expect(pairsInBoth(first, second)).toBeLessThanOrEqual(6);
    expect(sameRoleTwice(first, second)).toBeLessThanOrEqual(4);
  });

  it('gives each student the role after the one they had', () => {
    const last = roles.map((role, i) => ({ studentId: `s${i}`, group: 1, role }));
    const made = make({ ids: ids(4), size: fours, roles, last });
    const had = Object.fromEntries(made.members.map((m) => [m.studentId, m.role]));
    expect(had).toEqual({ s0: 'Recorder', s1: 'Timekeeper', s2: 'Reporter', s3: 'Materials' });
  });

  it('repeats only the one role it has to', () => {
    // All four had Materials: one moves on to Recorder, and one of the other three has to keep it.
    const last = ids(4).map((studentId) => ({ studentId, group: 1, role: 'Materials' }));
    for (let i = 0; i < 50; i++) {
      const made = make({ ids: ids(4), size: fours, roles, last });
      expect(made.members.map((m) => m.role).sort()).toEqual([...roles].sort());
      expect(sameRoleTwice({ members: last }, made)).toBe(1);
    }
  });

  it('passes a single role to someone else every time', () => {
    let last: Member[] = [];
    let holder: string | undefined;
    for (let i = 0; i < 40; i++) {
      last = make({ ids: ids(4), roles: ['Leader'], last }).members;
      const now = last.find((m) => m.role === 'Leader')!.studentId;
      expect(now).not.toBe(holder);
      holder = now;
    }
  });

  it('reaches all four with two roles within two groupings', () => {
    let last: Member[] = [];
    const held: string[][] = [];
    for (let i = 0; i < 40; i++) {
      last = make({ ids: ids(4), roles: ['Leader', 'Recorder'], last }).members;
      held.push(last.filter((m) => m.role !== null).map((m) => m.studentId));
    }
    for (let i = 1; i < held.length; i++) {
      expect([...held[i - 1]!, ...held[i]!].sort()).toEqual(ids(4));
    }
  });

  it('gives first claim to a student who had no role, then hands the others on', () => {
    const last = roles.map((role, i) => ({ studentId: `s${i}`, group: 1, role }));
    for (let i = 0; i < 20; i++) {
      const made = make({ ids: ids(5), size: { by: 'count', count: 1 }, roles, last });
      const has = new Map(made.members.map((m) => [m.studentId, m.role]));
      expect(has.get('s4')).not.toBeNull();
      expect(roles.filter((_, k) => has.get(`s${k}`) === roles[(k + 1) % 4])).toHaveLength(3);
      expect(sameRoleTwice({ members: last }, made)).toBe(0);
    }
  });

  it('gives each role once, and none to the rest of a large group', () => {
    const made = make({ ids: ids(6), size: { by: 'count', count: 1 }, roles });
    expect(made.members.map((m) => m.role).filter((role) => role !== null).sort()).toEqual([...roles].sort());
    expect(made.members.filter((m) => m.role === null)).toHaveLength(2);
  });

  it('fills the first roles of the list in a small group', () => {
    const last = [{ studentId: 's0', group: 1, role: 'Timekeeper' }];
    const made = make({ ids: ids(2), roles, last });
    expect(made.members.map((m) => m.role).sort()).toEqual(['Materials', 'Recorder']);
  });

  it('starts over from a role that has since been removed', () => {
    const last = [{ studentId: 'a', group: 1, role: 'Gone' }];
    expect(make({ ids: ['a'], roles, last }).members[0]!.role).toBe('Materials');
  });

  it('ignores students of last time who are not here', () => {
    const last = [
      { studentId: 'gone', group: 1, role: 'Materials' },
      { studentId: 'a', group: 1, role: null },
    ];
    expect(make({ ids: ['a', 'b'], last }).members).toHaveLength(2);
  });

  it('has no roles when there are none', () => {
    expect(make({ ids: ids(8) }).members.every((m) => m.role === null)).toBe(true);
  });
});

// A loose guard against it getting far slower. It usually takes a few milliseconds.
it('groups a full class with pairs, a last grouping and roles well within half a second', () => {
  const last = make({ ids: ids(36), roles }).members;
  const start = performance.now();
  make({ ids: ids(36), keepApart: eightPairs, last, roles });
  expect(performance.now() - start).toBeLessThan(500);
});
