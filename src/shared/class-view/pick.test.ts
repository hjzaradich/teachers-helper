import { expect, it } from 'vitest';
import { pickNext } from './pick';

/** The same numbers on every run (mulberry32). */
function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const seeded = seededRandom(1);
const ids = (n: number) => Array.from({ length: n }, (_, i) => `s${i}`);

/** Picks `times` in a row, each from where the last left off. */
function run(who: string[], times: number, random = seeded): string[] {
  let picked: string[] = [];
  return Array.from({ length: times }, () => {
    const next = pickNext(who, picked, random)!;
    picked = next.picked;
    return next.id;
  });
}

it('picks everyone once before anyone twice, and never one twice running', () => {
  const order = run(ids(30), 60);
  expect(new Set(order.slice(0, 30)).size).toBe(30);
  expect(new Set(order.slice(30)).size).toBe(30);
  expect(order[30]).not.toBe(order[29]);
});

it('never picks one twice running across many rounds of a tiny class', () => {
  const order = run(ids(2), 200);
  expect(order.filter((id, i) => id === order[i - 1])).toEqual([]);
});

it('leaves out someone who has left, and takes in someone new', () => {
  expect(pickNext(['a', 'c'], ['a', 'b'], seeded)!.id).toBe('c');
  expect(pickNext([], ['a'], seeded)).toBeNull();
});

it('remembers someone who is away for one pick', () => {
  const away = pickNext(['b', 'c'], ['a'], seeded)!;
  expect(away.picked).toEqual(['a', away.id]);
});

it('starts the list again once everyone has had a turn', () => {
  const next = pickNext(['a', 'b'], ['a', 'b'], seeded)!;
  expect(next).toEqual({ id: 'a', picked: ['a'] });
});

it('picks the only student every time', () => {
  expect(run(['a'], 3)).toEqual(['a', 'a', 'a']);
});

it('does not give a student listed twice a second turn', () => {
  expect(run(['a', 'a', 'b'], 2).sort()).toEqual(['a', 'b']);
});

it('does not change the list it was given', () => {
  const before = ['a'];
  pickNext(['a', 'b'], before, seeded);
  expect(before).toEqual(['a']);
});
