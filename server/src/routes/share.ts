import { Router } from 'express';
import * as store from '../services/store.js';

export const shareRouter = Router();

/**
 * Public card read (no login). AC-9 privacy red line: response body is a strict
 * whitelist — {title, content, publishedAt} only. Never diary_id, never original text.
 */
shareRouter.get('/share/:shareId', (req, res) => {
  const card = store.getCardByShareId(req.params.shareId);
  if (!card || !card.published_at) {
    res.status(404).json({ error: 'not_found' });
    return;
  }
  res.json({ title: card.title, content: card.content, publishedAt: card.published_at });
});
