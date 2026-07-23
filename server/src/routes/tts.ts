/**
 * Realtime TTS SSE route (AC-17).
 *
 * `GET /api/tts/status` — cheap capability probe for the client so it can fall
 * back to the browser engine when the relay isn't configured.
 *
 * `GET /api/tts?text=&voice=` — opens the backend gateway and streams the
 * relay's neural audio to the browser as Server-Sent Events:
 *   event: audio\ndata: <base64 PCM16 chunk>
 *   event: done\ndata: {}
 *   event: error\ndata: {"reason":"..."}
 * PCM16 is signed little-endian, 24 kHz, mono — the client plays it via Web
 * Audio. GET (not POST) so the browser's EventSource-style consumers and our
 * curl smoke tests both work; the text rides in the query string.
 */

import { Router } from 'express';
import {
  synthesize,
  realtimeConfigured,
  resolveVoice,
  SUPPORTED_VOICES,
} from '../services/realtimeTts.js';

export const ttsRouter = Router();

ttsRouter.get('/tts/status', (_req, res) => {
  res.json({ realtime: realtimeConfigured(), voices: SUPPORTED_VOICES });
});

ttsRouter.get('/tts', async (req, res) => {
  const text = String(req.query.text ?? '').trim();
  if (text === '') {
    res.status(400).json({ error: 'empty_text' });
    return;
  }
  if (!realtimeConfigured()) {
    res.status(503).json({ error: 'realtime_unavailable' });
    return;
  }

  const voice = resolveVoice(
    typeof req.query.voice === 'string' ? req.query.voice : undefined,
  );

  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });

  let closed = false;
  const send = (event: string, data: string): void => {
    if (closed) return;
    res.write(`event: ${event}\ndata: ${data}\n\n`);
  };

  // If the browser navigates away mid-read, stop forwarding.
  req.on('close', () => {
    closed = true;
  });

  await synthesize(text, voice, {
    onAudio: (b64) => send('audio', b64),
    onDone: () => {
      send('done', '{}');
      if (!closed) res.end();
    },
    onError: (reason) => {
      send('error', JSON.stringify({ reason }));
      if (!closed) res.end();
    },
  });
});
