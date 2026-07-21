// v2 AC-15: async mood classification after a diary is finished.
// Never blocks or fails the finish flow — all errors are logged and swallowed.

import * as store from './store.js';
import { classifyMoodText } from './llm.js';

/**
 * Classify one finished diary's mood from its user messages and persist it.
 * Skips diaries that are missing, empty, or already classified (idempotent —
 * repeated /finish calls and lazy-finish sweeps won't re-hit the LLM).
 */
export async function classifyMood(diaryId: string): Promise<void> {
  const diary = store.getDiary(diaryId);
  if (!diary || diary.mood_color) return;
  const userText = store
    .getMessages(diaryId)
    .filter((m) => m.role === 'user')
    .map((m) => m.content)
    .join('\n');
  if (!userText.trim()) return;
  const { color, label } = await classifyMoodText(userText); // has one internal retry
  store.setDiaryMood(diaryId, color, label);
  console.log(`[mood] diary ${diaryId} → ${color}/${label}`);
}

/** Fire-and-forget entry point used by POST /finish and the lazy-finish listener. */
export function classifyMoodFireAndForget(diaryId: string): void {
  classifyMood(diaryId).catch((err) => {
    console.error(`[mood] classify failed for diary ${diaryId} (ignored):`, err);
  });
}
