/**
 * Does one piece of work at a time. One that nobody wants any more when its turn comes is left out, and gives undefined:
 * so stepping through quickly never has more than one large file in memory that is not shown.
 */
export function inTurn(): <T>(isWanted: () => boolean, work: () => Promise<T>) => Promise<T | undefined> {
  let last: Promise<unknown> = Promise.resolve();
  return (isWanted, work) => {
    const done = last.then(() => (isWanted() ? work() : undefined));
    last = done.catch(() => {});
    return done;
  };
}
