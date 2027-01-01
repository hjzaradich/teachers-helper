import type { Random } from './pick';

export type GroupSize = { by: 'size'; size: number } | { by: 'count'; count: number };

export interface Member {
  studentId: string;
  /** Counted from 1. */
  group: number;
  role: string | null;
}

const BROKEN_PAIR = 1000;
const REPEATED_PAIR = 1;
const STARTS = 40;

/**
 * Puts the students into groups: keep-apart pairs in different groups where that can be done,
 * then as few pairs as possible who sat together last time, then roles handed on.
 */
export function makeGroups(o: {
  ids: string[];
  size: GroupSize;
  keepApart: [string, string][];
  last: Member[];
  roles: string[];
  random: Random;
}): { members: Member[]; brokenPairs: [string, string][] } {
  const ids = [...new Set(o.ids)];
  if (ids.length === 0) return { members: [], brokenPairs: [] };

  const indexOf = new Map(ids.map((id, i) => [id, i]));
  // cost[i][j] is what it costs to put students i and j in one group.
  const cost = ids.map(() => ids.map(() => 0));
  const add = (i: number, j: number, amount: number) => {
    cost[i]![j]! += amount;
    cost[j]![i]! += amount;
  };

  // Pairs naming someone who is not here are left out, and a pair given twice counts once.
  const apart: { pair: [string, string]; i: number; j: number }[] = [];
  const apartCount = ids.map(() => 0);
  for (const pair of o.keepApart) {
    const i = indexOf.get(pair[0]);
    const j = indexOf.get(pair[1]);
    if (i === undefined || j === undefined || i === j || cost[i]![j]! >= BROKEN_PAIR) continue;
    add(i, j, BROKEN_PAIR);
    apart.push({ pair, i, j });
    apartCount[i]!++;
    apartCount[j]!++;
  }

  const lastHere = o.last.filter((member) => indexOf.has(member.studentId));
  lastHere.forEach((a, n) => {
    for (const b of lastHere.slice(n + 1)) {
      if (a.group === b.group && a.studentId !== b.studentId) {
        add(indexOf.get(a.studentId)!, indexOf.get(b.studentId)!, REPEATED_PAIR);
      }
    }
  });

  const sizes = groupSizes(ids.length, o.size);
  let best = grouping(cost, apartCount, sizes, o.random);
  for (let start = 1; start < STARTS && best.total > 0; start++) {
    const next = grouping(cost, apartCount, sizes, o.random);
    if (next.total < best.total) best = next;
  }

  const hadRole = new Map(lastHere.map((member) => [member.studentId, member.role]));
  const members = best.groups.flatMap((group, n) => {
    const names = group.map((i) => ids[i]!);
    const roles = handOut(names, o.roles, hadRole, o.random);
    return names.map((studentId, k) => ({ studentId, group: n + 1, role: roles[k]! }));
  });

  const groupOf = new Map(best.groups.flatMap((group, n) => group.map((i) => [i, n] as const)));
  const brokenPairs = apart.filter(({ i, j }) => groupOf.get(i) === groupOf.get(j)).map(({ pair }) => pair);
  return { members, brokenPairs };
}

/** How many go in each group, the larger groups first. */
function groupSizes(students: number, size: GroupSize): number[] {
  const wanted = size.by === 'count' ? size.count : Math.round(students / Math.max(1, size.size));
  const count = Math.min(students, Math.max(1, Math.floor(wanted)));
  const least = Math.floor(students / count);
  return Array.from({ length: count }, (_, i) => (i < students % count ? least + 1 : least));
}

/** One try: place the students one at a time, then swap two while that makes it cheaper. */
function grouping(
  cost: number[][],
  apartCount: number[],
  sizes: number[],
  random: Random,
): { groups: number[][]; total: number } {
  // The hardest to place go first. The sort keeps the shuffled order among equals.
  const order = shuffle(
    cost.map((_, i) => i),
    random,
  ).sort((a, b) => apartCount[b]! - apartCount[a]!);

  const groups: number[][] = sizes.map(() => []);
  const groupOf: number[] = [];
  // link[i][g] is what student i costs beside the members of group g.
  const link = cost.map(() => sizes.map(() => 0));
  const count = (student: number, group: number, sign: 1 | -1) => {
    link.forEach((row, i) => (row[group]! += sign * cost[i]![student]!));
  };

  for (const student of order) {
    const open = sizes.map((_, g) => g).filter((g) => groups[g]!.length < sizes[g]!);
    const cheapest = Math.min(...open.map((g) => link[student]![g]!));
    const choices = open.filter((g) => link[student]![g] === cheapest);
    const group = choices[Math.floor(random() * choices.length)]!;
    groups[group]!.push(student);
    groupOf[student] = group;
    count(student, group, 1);
  }

  let swapped = true;
  while (swapped) {
    swapped = false;
    for (const a of order) {
      for (const b of order) {
        const g = groupOf[a]!;
        const h = groupOf[b]!;
        if (g === h) continue;
        const change =
          link[a]![h]! - link[a]![g]! + link[b]![g]! - link[b]![h]! - 2 * cost[a]![b]!;
        if (change >= 0) continue;
        groups[g]![groups[g]!.indexOf(a)] = b;
        groups[h]![groups[h]!.indexOf(b)] = a;
        groupOf[a] = h;
        groupOf[b] = g;
        count(a, g, -1);
        count(b, g, 1);
        count(b, h, -1);
        count(a, h, 1);
        swapped = true;
      }
    }
  }

  // Each pair is counted from both ends.
  const total = groupOf.reduce((sum, g, i) => sum + link[i]![g]!, 0) / 2;
  return { groups, total };
}

/**
 * The role of each student in one group. A group uses as many roles as it has students,
 * from the top of the list, and each role once. In this order of importance: students who
 * had no role last time get one, nobody keeps theirs, and the others get the one after it.
 */
function handOut(
  students: string[],
  roles: string[],
  hadRole: Map<string, string | null>,
  random: Random,
): (string | null)[] {
  const used = Math.min(students.length, roles.length);
  const had = students.map((id) => roles.indexOf(hadRole.get(id) ?? ''));
  // Each weight is more than everything below it can add up to with eight roles.
  const worth = (k: number, role: number) => {
    if (had[k]! < 0) return 10_000;
    if (role === had[k]) return -100;
    return role === (had[k]! + 1) % roles.length ? 1 : 0;
  };

  // Every way of handing out the roles, built up one student at a time. A set of roles is
  // a number with one bit for each, and best holds the best hand-out found for each set.
  let best = new Map([[0, { score: 0, given: new Map<number, number>() }]]);
  // Shuffled, so that a tie does not always go to the same student.
  for (const k of shuffle([...students.keys()], random)) {
    const next = new Map(best);
    for (const [set, { score, given }] of best) {
      for (let role = 0; role < used; role++) {
        const bit = 1 << role;
        if (set & bit) continue;
        const total = score + worth(k, role);
        const other = next.get(set | bit);
        if (other && other.score >= total) continue;
        next.set(set | bit, { score: total, given: new Map(given).set(k, role) });
      }
    }
    best = next;
  }

  const { given } = best.get((1 << used) - 1)!;
  return students.map((_, k) => roles[given.get(k) ?? -1] ?? null);
}

function shuffle<T>(items: T[], random: Random): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [items[i], items[j]] = [items[j]!, items[i]!];
  }
  return items;
}
