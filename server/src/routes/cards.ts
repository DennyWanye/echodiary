import { Router } from 'express';
import * as store from '../services/store.js';
import { anonymize, LlmFormatError, LlmTimeoutError } from '../services/llm.js';

export const cardsRouter = Router();

/**
 * Generate (or regenerate) the anonymous card for a diary. Repeated calls overwrite the
 * diary's single unpublished card (upsert) instead of accumulating.
 * Response contract: {card:{id,title,content,shareId}} — shareId is null until published.
 */
cardsRouter.post('/diaries/:id/card', async (req, res) => {
  const diary = store.getDiary(req.params.id);
  if (!diary) {
    res.status(404).json({ error: 'not_found' });
    return;
  }
  const userText = store
    .getMessages(diary.id)
    .filter((m) => m.role === 'user')
    .map((m) => m.content)
    .join('\n');
  if (!userText) {
    res.status(400).json({ error: 'empty_diary' });
    return;
  }
  try {
    const { title, content } = await anonymize(userText);
    const card = store.upsertCard(diary.id, title, content);
    res.json({
      card: { id: card.id, title: card.title, content: card.content, shareId: card.share_id },
    });
  } catch (err) {
    if (err instanceof LlmFormatError) {
      res.status(502).json({ error: 'llm_format', message: '卡片生成结果不完整，请点"重新生成"再试一次。' });
      return;
    }
    if (err instanceof LlmTimeoutError) {
      res.status(502).json({ error: 'llm_timeout', message: '卡片生成超时了，请点"重新生成"再试一次。' });
      return;
    }
    throw err;
  }
});

/** Idempotent publish: an already-published card returns its existing shareId. */
cardsRouter.post('/cards/:id/publish', (req, res) => {
  const card = store.publishCard(req.params.id);
  if (!card || !card.share_id) {
    res.status(404).json({ error: 'not_found' });
    return;
  }
  res.json({ shareId: card.share_id });
});
