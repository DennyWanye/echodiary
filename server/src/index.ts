import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from './env.js';

const app = express();
app.use(express.json());

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, mock: env.LLM_MOCK !== '' });
});

// Routers are mounted here as they land (Task 4/5):
// app.use('/api', diariesRouter); app.use('/api', cardsRouter); ...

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
  res.status(500).json({ error: 'internal_error', message: err.message });
});

app.listen(env.PORT, () => {
  console.log(`[echodiary] server on :${env.PORT} (mock=${env.LLM_MOCK || 'off'})`);
});
