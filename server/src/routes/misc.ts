import { Router } from 'express';
import { env } from '../env.js';
import * as store from '../services/store.js';
import { dailyPrompt } from '../services/llm.js';

export const miscRouter = Router();

miscRouter.get('/health', (_req, res) => {
  res.json({ ok: true, mock: env.LLM_MOCK !== '' });
});

/** Local calendar date (YYYY-MM-DD) — the "same day" cache key for AC-7. */
function localDate(): string {
  const d = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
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
