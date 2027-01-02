// The seating chart. Row 0 is at the front of the room, and column 0 at the left.

export interface Seat {
  row: number;
  col: number;
}

/** A grid has at least one and at most this many rows, and seats in a row. */
export const MOST_SEATS_EACH_WAY = 12;

/**
 * Where those without a seat go, in the order given, into the free seats from the front left, row by
 * row. `left` counts those for whom there is none.
 */
export function fillSeats(
  students: { id: string; seat: Seat | null }[],
  rows: number,
  cols: number,
): { placed: { id: string; seat: Seat }[]; left: number } {
  const taken = new Set(students.flatMap(({ seat }) => (seat ? [`${seat.row},${seat.col}`] : [])));
  const free: Seat[] = [];
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      if (!taken.has(`${row},${col}`)) free.push({ row, col });
    }
  }
  const waiting = students.filter(({ seat }) => !seat);
  const placed = waiting.slice(0, free.length).map(({ id }, i) => ({ id, seat: free[i]! }));
  return { placed, left: waiting.length - placed.length };
}

/** Those whose seats are not in a grid of this size. */
export function outsideGrid<T extends { seat: Seat | null }>(students: T[], rows: number, cols: number): T[] {
  return students.filter(({ seat }) => seat && (seat.row >= rows || seat.col >= cols));
}
