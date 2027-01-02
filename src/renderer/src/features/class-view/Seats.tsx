import { Fit } from './Fit';
import { changeVisit, useVisit, type Shown } from './visit';

const seatKey = (row: number, col: number) => `${row},${col}`;
const count = (n: number) => Array.from({ length: n }, (_, i) => i);

export function Seats({ data: { students, rows, cols } }: Pick<Shown, 'data'>) {
  const { fromBack } = useVisit();
  const sitting = new Map(students.flatMap(({ seat, shownName }) => (seat ? [[seatKey(seat.row, seat.col), shownName] as const] : [])));
  const waiting = students.filter(({ seat }) => !seat);
  // From the back the whole room is turned around: the last row comes first, and its last seat too.
  const inOrder = (n: number) => (fromBack ? count(n).reverse() : count(n));
  const front = <p className="class-view-front">Front of the room</p>;

  return (
    <section className="class-view-seats" aria-label="Seats">
      {sitting.size > 0 && (
        <div className="class-view-controls" role="group" aria-label="Seen from">
          <button type="button" aria-pressed={!fromBack} onClick={() => changeVisit({ fromBack: false })}>
            From the front
          </button>
          <button type="button" aria-pressed={fromBack} onClick={() => changeVisit({ fromBack: true })}>
            From the back
          </button>
        </div>
      )}
      <Fit most={9} className="class-view-room">
        {sitting.size > 0 && (
          <>
            {!fromBack && front}
            <div
              className="class-view-chart"
              role="table"
              aria-label="Seating chart"
              style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` }}
            >
              {inOrder(rows).map((row) => (
                <div key={row} role="row">
                  {inOrder(cols).map((col) => {
                    const name = sitting.get(seatKey(row, col));
                    return (
                      <div key={col} role="cell" data-fit="" className={name ? 'class-view-taken' : undefined}>
                        {name}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
            {fromBack && front}
          </>
        )}
        {waiting.length > 0 && (
          <div className="class-view-waiting">
            <h2>Without a seat</h2>
            <ul>
              {waiting.map(({ id, shownName }) => (
                <li key={id}>{shownName}</li>
              ))}
            </ul>
          </div>
        )}
        {students.length === 0 && <p>This class has no students yet.</p>}
      </Fit>
    </section>
  );
}
