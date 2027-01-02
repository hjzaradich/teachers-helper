import { describe, expect, it } from 'vitest';
import { fillSeats, outsideGrid } from './seating';

const at = (row: number, col: number) => ({ row, col });
const s = (id: string, seat: { row: number; col: number } | null = null) => ({ id, seat });

describe('fillSeats', () => {
  it('seats the waiting students in the order given, in the free seats from the front left', () => {
    const students = [s('a'), s('b', at(0, 0)), s('c'), s('d')];
    expect(fillSeats(students, 2, 2)).toEqual({
      placed: [
        { id: 'a', seat: at(0, 1) },
        { id: 'c', seat: at(1, 0) },
        { id: 'd', seat: at(1, 1) },
      ],
      left: 0,
    });
  });

  it('seats as many as fit and counts the rest', () => {
    expect(fillSeats([s('a'), s('b'), s('c')], 1, 1)).toEqual({ placed: [{ id: 'a', seat: at(0, 0) }], left: 2 });
  });
});

describe('outsideGrid', () => {
  it('is those who would lose their seats in a grid of that size', () => {
    const students = [s('a', at(0, 0)), s('b', at(2, 0)), s('c', at(0, 2)), s('d')];
    expect(outsideGrid(students, 2, 2).map(({ id }) => id)).toEqual(['b', 'c']);
  });
});
