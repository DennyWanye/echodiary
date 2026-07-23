/**
 * Tarot portrait route (AC-19 / AC-20).
 *
 * `GET /api/tarot`  — today's cached reading, or 404 `not_drawn` if none yet.
 * `POST /api/tarot` — (re)draw from ALL finished diaries. Needs ≥ 2 diaries
 *                     (else 409 `not_enough_diaries`); on LLM failure 502
 *                     `llm_failed`. Same-day UPSERT so re-drawing overwrites.
 *
 * Response shape the client (`pages/Tarot.tsx`) expects:
 *   { reading: { cards: [...], summary, diaryCount, drawnAt } }
 * The digest fed to the model mirrors the weekly-echo format —
 * 【日记N｜日期】 sections of the user's own utterances — so the reading is
 * grounded in real diary content, not generic horoscope talk.
 */

import { Router } from 'express';
import * as store from '../services/store.js';
import { drawTarot, LlmTimeoutError, LlmFormatError } from '../services/llm.js';

export const tarotRouter = Router();

/** Local calendar date (YYYY-MM-DD) — the same-day cache key. */
function todayDate(): string {
  const d = new Date();
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

const MIN_DIARIES = 2;

tarotRouter.get('/tarot', (_req, res) => {
  const row = store.getTarotReading(todayDate());
  if (!row) {
    res.status(404).json({ error: 'not_drawn' });
    return;
  }
  res.json({ reading: JSON.parse(row.payload) });
});

tarotRouter.post('/tarot', async (_req, res) => {
  const diaries = store.listAllFinishedDiaries();

  // Build the digest from the user's own words across every finished diary.
  const sections: string[] = [];
  for (const [i, diary] of diaries.entries()) {
    const userText = store
      .getMessages(diary.id)
      .filter((m) => m.role === 'user')
      .map((m) => m.content)
      .join('\n');
    if (!userText.trim()) continue;
    sections.push(`【日记${i + 1}｜${diary.created_at.slice(0, 10)}】\n${userText}`);
  }

  if (sections.length < MIN_DIARIES) {
    res.status(409).json({ error: 'not_enough_diaries' });
    return;
  }

  try {
    const data = await drawTarot(sections.join('\n\n'));
    const reading = {
      cards: data.cards,
      summary: data.summary,
      diaryCount: sections.length,
      drawnAt: new Date().toISOString(),
    };
    store.upsertTarotReading(todayDate(), JSON.stringify(reading), sections.length);
    res.json({ reading });
  } catch (err) {
    console.error('[tarot] draw failed:', err);
    if (err instanceof LlmTimeoutError || err instanceof LlmFormatError) {
      res.status(502).json({ error: 'llm_failed' });
      return;
    }
    throw err;
  }
});
