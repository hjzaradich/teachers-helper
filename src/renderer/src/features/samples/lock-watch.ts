import { on } from '../../api';

let locks = 0;
on('vault:state', ({ state }) => {
  if (state === 'locked') locks++;
});

/** Notes the moment. What it returns says whether the app has stayed open since, without a lock. */
export function openSince(): () => boolean {
  const before = locks;
  return () => locks === before;
}
