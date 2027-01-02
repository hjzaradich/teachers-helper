import { useEffect, useState } from 'react';

/** The time in milliseconds, kept right while the page stays open. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const look = () => setNow(Date.now());
    const timer = setInterval(look, 15_000);
    window.addEventListener('focus', look); // timers stand still while the Mac sleeps
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', look);
    };
  }, []);
  return now;
}
