/**
 * Device TTS routes (AC-17). Two relay engines behind one capability probe:
 *
 * `GET /api/tts/status` — reports which engines are usable so the client can
 * pick / fall back: `{ realtime, speech, voices, defaultSpeechVoice }`.
 *
 * `GET /api/tts?text=&voice=` — REALTIME engine: opens the backend WSS gateway
 * and streams the relay's neural audio to the browser as Server-Sent Events:
 *   event: audio\ndata: <base64 PCM16 chunk>
 *   event: done\ndata: {}
 *   event: error\ndata: {"reason":"..."}
 * PCM16 is signed little-endian, 24 kHz, mono — the client plays it via Web
 * Audio. GET (not POST) so EventSource-style consumers and curl both work.
 *
 * `GET /api/tts/speak?text=&voice=&format=` — ONE-SHOT engine: proxies the
 * relay's `POST /v1/audio/speech` (CosyVoice) and returns the whole audio blob
 * (mp3 by default) in one response. Cheaper, lower-latency, no streaming.
 */

import { Router } from 'express';
import {
  synthesize,
  realtimeConfigured,
  resolveVoice,
  SUPPORTED_VOICES,
} from '../services/realtimeTts.js';
import {
  synthesizeOnce,
  speechConfigured,
  DEFAULT_SPEECH_VOICE,
} from '../services/speechTts.js';

export const ttsRouter = Router();

ttsRouter.get('/tts/status', (_req, res) => {
  res.json({
    realtime: realtimeConfigured(),
    speech: speechConfigured(),
    voices: SUPPORTED_VOICES,
    defaultSpeechVoice: DEFAULT_SPEECH_VOICE,
  });
});

const SPEECH_FORMATS = new Set(['mp3', 'wav', 'pcm', 'opus']);

ttsRouter.get('/tts/speak', async (req, res) => {
  const text = String(req.query.text ?? '').trim();
  if (text === '') {
    res.status(400).json({ error: 'empty_text' });
    return;
  }
  if (!speechConfigured()) {
    res.status(503).json({ error: 'speech_unavailable' });
    return;
  }
  const voice =
    typeof req.query.voice === 'string' && req.query.voice.trim()
      ? req.query.voice.trim()
      : DEFAULT_SPEECH_VOICE;
  const fmtRaw = typeof req.query.format === 'string' ? req.query.format : 'mp3';
  const format = SPEECH_FORMATS.has(fmtRaw) ? fmtRaw : 'mp3';

  const result = await synthesizeOnce(text, voice, format);
  if (!result.ok || !result.body) {
    res
      .status(result.status ?? 502)
      .json({ error: 'speech_failed', detail: result.error });
    return;
  }
  res.setHeader('Content-Type', result.contentType ?? 'audio/mpeg');
  res.setHeader('Cache-Control', 'no-store');
  res.send(result.body);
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
