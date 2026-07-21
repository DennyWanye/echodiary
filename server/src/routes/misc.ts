import { Router } from 'express';
import { env } from '../env.js';
import * as store from '../services/store.js';
import { dailyPrompt, weeklyEcho, LlmTimeoutError, LlmFormatError } from '../services/llm.js';

export const miscRouter = Router();

miscRouter.get('/health', (_req, res) => {
  res.json({ ok: true, mock: env.LLM_MOCK !== '' });
});

/** Local calendar date (YYYY-MM-DD) — the "same day" cache key for AC-7. */
function localDate(d: Date = new Date()): string {
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

/** Monday of the current local week (YYYY-MM-DD) — cache key for AC-14. */
function currentWeekStart(): string {
  const d = new Date();
  const daysSinceMonday = (d.getDay() + 6) % 7; // Mon=0 … Sun=6
  d.setDate(d.getDate() - daysSinceMonday);
  return localDate(d);
}

/** ISO instant of local midnight today — "today" lower bound for GET /mood-today. */
function todayStartIso(): string {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
}

/** Daily opener: cached per local day in the DB — second call the same day never hits the LLM. */
miscRouter.get('/daily-prompt', async (_req, res) => {
  const date = localDate();
  const cached = store.getDailyPrompt(date);
  if (cached !== undefined) {
    res.json({ prompt: cached });
    return;
  }
  try {
    const prompt = await dailyPrompt();
    store.setDailyPrompt(date, prompt);
    res.json({ prompt });
  } catch (err) {
    console.error('[misc] daily-prompt failed:', err);
    res.status(502).json({ error: 'llm_failed', message: '今日引子生成失败' });
  }
});

// ---------- v2 AC-14: weekly echo letter ----------

/** Cached letter for the current week, or 404 {error:'not_generated'} if not yet generated. */
miscRouter.get('/weekly-echo', (_req, res) => {
  const echo = store.getWeeklyEcho(currentWeekStart());
  if (!echo) {
    res.status(404).json({ error: 'not_generated' });
    return;
  }
  res.json({
    letter: { content: echo.content, weekStart: echo.week_start, diaryCount: echo.diary_count },
  });
});

/**
 * Generate (or regenerate) this week's letter from the past 7 days' finished diaries.
 * UPSERT on week_start: regenerating overwrites the same row. 409 when no diaries.
 */
miscRouter.post('/weekly-echo', async (_req, res) => {
  const sinceIso = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const diaries = store.listFinishedDiariesSince(sinceIso);

  const sections: string[] = [];
  for (const [i, diary] of diaries.entries()) {
    const userText = store
      .getMessages(diary.id)
      .filter((m) => m.role === 'user')
      .map((m) => m.content)
      .join('\n');
    if (!userText.trim()) continue; // finished-but-empty diaries add nothing to the letter
    sections.push(`【日记${i + 1}｜${diary.created_at.slice(0, 10)}】\n${userText}`);
  }
  if (sections.length === 0) {
    res.status(409).json({ error: 'no_diaries' });
    return;
  }

  try {
    const content = await weeklyEcho(sections.join('\n\n'));
    const weekStart = currentWeekStart();
    const echo = store.upsertWeeklyEcho(weekStart, content, sections.length);
    res.json({
      letter: { content: echo.content, weekStart: echo.week_start, diaryCount: echo.diary_count },
    });
  } catch (err) {
    console.error('[misc] weekly-echo failed:', err);
    const message =
      err instanceof LlmTimeoutError
        ? '这封信写得有点久，超时了。请再试一次。'
        : '本周回声生成失败，请再试一次。';
    if (err instanceof LlmTimeoutError || err instanceof LlmFormatError) {
      res.status(502).json({ error: 'llm_failed', message });
      return;
    }
    throw err;
  }
});

// ---------- v2 AC-15: today's mood (drives the light-orb idle color) ----------

miscRouter.get('/mood-today', (_req, res) => {
  const mood = store.getLatestMoodSince(todayStartIso());
  if (!mood) {
    res.status(404).json({ error: 'no_mood' });
    return;
  }
  res.json({ color: mood.mood_color, label: mood.mood_label });
});
