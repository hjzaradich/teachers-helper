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
    const roles = handOut(names, o.roles, hadRole);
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
 * from the top of the list, and each role once.
 */
function handOut(
  students: string[],
  roles: string[],
  hadRole: Map<string, string | null>,
): (string | null)[] {
  const used = Math.min(students.length, roles.length);
  const had = students.map((id) => roles.indexOf(hadRole.get(id) ?? ''));
  const next = had.map((role) => (role < 0 ? -1 : (role + 1) % roles.length));
  const given = students.map(() => -1);
  const free = (role: number) => role >= 0 && role < used && !given.includes(role);

  // First, everyone who can have the role after the one they had.
  next.forEach((role, k) => {
    if (free(role)) given[k] = role;
  });

  // Then the others, those without a role last time first. Not the same again if it can be helped.
  const others = students.map((_, k) => k).filter((k) => given[k] === -1);
  for (const k of others.sort((a, b) => Number(had[a]! >= 0) - Number(had[b]! >= 0))) {
    const from = Math.max(next[k]!, 0);
    const inTurn = roles.map((_, step) => (from + step) % roles.length).filter(free);
    given[k] = inTurn.find((role) => role !== had[k]) ?? inTurn[0] ?? -1;
  }

  // Last, trade with someone where that spares a student the same role twice.
  const repeats = (k: number, role: number) => role >= 0 && role === had[k];
  const moves = (k: number, role: number) => (role >= 0 && role === next[k] ? 1 : 0);
  students.forEach((_, a) => {
    if (!repeats(a, given[a]!)) return;
    const b = students.findIndex(
      (_, k) =>
        k !== a &&
        !repeats(a, given[k]!) &&
        !repeats(k, given[a]!) &&
        moves(a, given[k]!) + moves(k, given[a]!) >= moves(a, given[a]!) + moves(k, given[k]!),
    );
    if (b >= 0) [given[a], given[b]] = [given[b]!, given[a]!];
  });

  return given.map((role) => roles[role] ?? null);
}

function shuffle<T>(items: T[], random: Random): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [items[i], items[j]] = [items[j]!, items[i]!];
  }
  return items;
}
