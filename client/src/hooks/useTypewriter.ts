import { useEffect, useRef, useState } from 'react';

/**
 * Paced typewriter (plan Task 12).
 *
 * The relay delivers a whole reply in a ~300ms burst, so rendering tokens as
 * they arrive makes the text pop in at once and the device loses its "speaking
 * to you" rhythm. This hook decouples arrival from display: `target` grows as
 * tokens land, `revealed` walks toward it at a human pace, speeding up when the
 * backlog is large so a long reply never lags absurdly behind.
 */
const TICK_MS = 32;
/** Backlog thresholds → characters revealed per tick. */
function charsPerTick(backlog: number): number {
  if (backlog > 240) return 6;
  if (backlog > 120) return 3;
  if (backlog > 60) return 2;
  return 1;
}

export function useTypewriter(target: string): {
  revealed: string;
  /** True once every arrived character has been shown. */
  caughtUp: boolean;
  /** Skip pacing and show everything now (errors, unmount-ish resets). */
  flush: () => void;
} {
  const [count, setCount] = useState(0);
  const targetRef = useRef(target);
  targetRef.current = target;

  // Reset when the stream restarts (new round clears the text).
  useEffect(() => {
    if (target === '') setCount(0);
    else if (count > target.length) setCount(target.length);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);

  useEffect(() => {
    if (count >= target.length) return;
    const id = window.setInterval(() => {
      setCount((c) => {
        const full = targetRef.current.length;
        if (c >= full) return c;
        return Math.min(full, c + charsPerTick(full - c));
      });
    }, TICK_MS);
    return () => window.clearInterval(id);
  }, [count, target.length]);

  return {
    revealed: target.slice(0, count),
    caughtUp: count >= target.length,
    flush: () => setCount(targetRef.current.length),
  };
}
