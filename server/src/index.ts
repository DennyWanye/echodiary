import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from './env.js';
import { diariesRouter } from './routes/diaries.js';
import { cardsRouter } from './routes/cards.js';
import { shareRouter } from './routes/share.js';
import { miscRouter } from './routes/misc.js';
import { ttsRouter } from './routes/tts.js';
import { tarotRouter } from './routes/tarot.js';
import * as store from './services/store.js';
import { classifyMoodFireAndForget } from './services/mood.js';

// v2 AC-15: diaries finished by the lazy idle-cleanup also get mood classification.
store.setLazyFinishListener(classifyMoodFireAndForget);

const app = express();
app.use(express.json());

// API routes (misc carries /api/health and /api/daily-prompt).
app.use('/api', miscRouter);
app.use('/api', diariesRouter);
app.use('/api', cardsRouter);
app.use('/api', shareRouter);
app.use('/api', ttsRouter);
app.use('/api', tarotRouter);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientDist = path.resolve(__dirname, '../../client/dist');
app.use(express.static(clientDist));
app.get(/^\/(?!api\/).*/, (_req, res) => {
  res.sendFile(path.join(clientDist, 'index.html'), (err) => {
    if (err) res.status(404).send('client not built yet — run `npm run build`');
  });
});

app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(err);
  // SSE routes report failures in-stream; once headers are out we can only end the stream.
  if (res.headersSent) {
    res.end();
    return;
  }
  res.status(500).json({ error: 'internal_error', message: err.message });
});

app.listen(env.PORT, () => {
  console.log(`[echodiary] server on :${env.PORT} (mock=${env.LLM_MOCK || 'off'})`);
});
