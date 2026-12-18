import { useEffect, useState } from 'react';

// Whole seconds since a moment (a Date.now()), counted up once a second. 0 without one, which stops the count
export function useElapsed(since: number | null): number {
  // When it was first shown, then the last tick. Before a moment that came later, which counts as 0 until the next tick
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (since === null) return;
    let tick: ReturnType<typeof setTimeout>;
    // On each whole second since the moment, so the count isn't behind by however late it was first shown
    const next = () => {
      tick = setTimeout(() => {
        setNow(Date.now());
        next();
      }, 1000 - ((Date.now() - since) % 1000));
    };
    next();
    return () => clearTimeout(tick);
  }, [since]);
  return since === null ? 0 : Math.max(0, Math.floor((now - since) / 1000));
}

// A request on its way, with how long it has waited once that's a second or more
export const waitingLabel = (seconds: number) => (seconds > 0 ? `Waiting… ${seconds} s` : 'Waiting…');

// A request stopped before its answer came, with how long it had waited
export const cancelledMessage = (afterMs: number) => {
  const seconds = Math.floor(afterMs / 1000);
  return seconds > 0 ? `Cancelled after ${seconds} s, before a response came.` : 'Cancelled before a response came.';
};
