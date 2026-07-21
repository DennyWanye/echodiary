/**
 * Mood spectrum palette (AC-15) — client-side mapping from mood category
 * to display color.
 *
 * Contract note: the server outputs `moodColor` (list items) / `color`
 * (mood-today). Per the v2 contract those carry the mood category key
 * (joy/warm/...); moodHex() maps keys to hex and passes through any literal
 * hex value defensively, so either server encoding renders correctly.
 */

export const MOOD_PALETTE: Record<string, string> = {
  joy: '#ffd166',
  warm: '#f2a65a',
  calm: '#6ea8ff',
  tired: '#9a8fb8',
  blue: '#5e81ac',
  anger: '#ff6b6b',
  misc: '#8fbfa3',
};

/**
 * Resolve a mood value to a hex color.
 * Accepts a palette key ('joy'…) or a literal '#rrggbb'; anything else
 * falls back to the misc green. undefined/null → undefined (no mood yet).
 */
export function moodHex(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  if (value.startsWith('#')) return value;
  return MOOD_PALETTE[value] ?? MOOD_PALETTE.misc;
}
