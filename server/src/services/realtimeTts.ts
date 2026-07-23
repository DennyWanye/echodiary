/**
 * Realtime neural TTS gateway (AC-17, "直连 realtime 语音").
 *
 * The relay's Realtime endpoint is guarded by an `Origin` allowlist that only
 * accepts `https://chinzy.com` — a browser cannot forge that header, so the
 * client can never connect directly. This backend gateway does it instead:
 * it mints an ephemeral token, opens the WSS with the allowed `Origin`, drives
 * the (GA-schema only) realtime protocol, and streams the PCM16 audio deltas
 * back out to whoever called it (the SSE route in routes/tts.ts).
 *
 * Protocol here is exactly the one proven by the spike that produced
 * voice-Serena.wav / voice-Ethan.wav: GA-schema `session.update`
 * ({type:'realtime', audio.output.{voice,format}}), a 600 ms settle before the
 * text item, then `response.create`. Beta-schema events are silently dropped
 * by the relay, so we do not use them.
 */

import WebSocket from 'ws';
import { env } from '../env.js';

const REALTIME_MODEL = 'qwen3.5-omni-realtime';

/**
 * The relay's full 11-voice roster (2026-07-23 relay update; discoverable via
 * `GET /v1/realtime/voices`). Serena = 成熟女声, Harvey = 低沉沉稳男声,
 * Maia = 温暖知性女声. First entry is the product default.
 */
export const SUPPORTED_VOICES = [
  'Serena',
  'Harvey',
  'Maia',
  'Ethan',
  'Tina',
  'Momo',
  'Dylan',
  'Sunny',
  'Cindy',
  'Jennifer',
  'Ryan',
] as const;
export type RealtimeVoice = (typeof SUPPORTED_VOICES)[number];
export const DEFAULT_VOICE: RealtimeVoice = 'Serena';

/** Wall-clock ceiling for a whole synthesis (matches AC-11's <15s budget × margin). */
const OVERALL_TIMEOUT_MS = 45_000;
/** First-audio budget, measured from when we send response.create (not connect). */
const FIRST_AUDIO_TIMEOUT_MS = 12_000;
/** Safety net: send the prompt anyway if no `session.updated` ack arrives by here. */
const ITEM_DELAY_MS = 2_000;

export function resolveVoice(raw: string | undefined): RealtimeVoice {
  const hit = SUPPORTED_VOICES.find(
    (v) => v.toLowerCase() === String(raw ?? '').toLowerCase(),
  );
  return hit ?? DEFAULT_VOICE;
}

/** Realtime TTS is only usable with a live relay (creds present, mock off). */
export function realtimeConfigured(): boolean {
  return Boolean(env.OPENAI_BASE_URL && env.OPENAI_API_KEY && !env.LLM_MOCK);
}

async function fetchEphemeralToken(): Promise<string> {
  const res = await fetch(`${env.OPENAI_BASE_URL}/v1/realtime/client_secrets`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.OPENAI_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: '{}',
  });
  if (!res.ok) {
    throw new Error(`client_secrets ${res.status}`);
  }
  const body = (await res.json()) as { value?: string };
  if (!body.value) throw new Error('client_secrets: no token');
  return body.value;
}

export interface TtsHandlers {
  /** One PCM16 (signed LE, 24 kHz, mono) chunk, base64-encoded. */
  onAudio: (base64Pcm16: string) => void;
  /** Synthesis finished cleanly (response.done seen). */
  onDone: () => void;
  /** Terminal failure — no further callbacks after this. */
  onError: (reason: string) => void;
}

/**
 * Synthesize `text` in `voice`, streaming audio through `h`. Resolves once the
 * stream is fully settled (done or error). Never rejects — the failure is
 * reported through `h.onError` so the SSE route can forward it in-band.
 */
export async function synthesize(
  text: string,
  voice: RealtimeVoice,
  h: TtsHandlers,
): Promise<void> {
  let token: string;
  try {
    token = await fetchEphemeralToken();
  } catch (err) {
    h.onError(`token_failed:${(err as Error).message}`);
    return;
  }

  // The relay now allows server-side direct connections with no Origin header
  // (a browser always sends Origin, so "no Origin" itself proves a non-browser
  // client; the ephemeral token is the real gate, checked before Origin). We no
  // longer forge `Origin: https://chinzy.com`.
  const url = `${env.OPENAI_BASE_URL.replace('https', 'wss')}/v1/realtime?model=${REALTIME_MODEL}`;
  const ws = new WebSocket(url, {
    headers: { Authorization: `Bearer ${token}` },
  });

  await new Promise<void>((resolve) => {
    let settled = false;
    let gotAudio = false;
    let promptSent = false;
    let itemTimer: ReturnType<typeof setTimeout> | null = null;
    let firstAudio: ReturnType<typeof setTimeout> | null = null;

    const finish = (fn: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(overall);
      if (firstAudio) clearTimeout(firstAudio);
      if (itemTimer) clearTimeout(itemTimer);
      try {
        ws.close();
      } catch {
        // already closing
      }
      fn();
      resolve();
    };

    const overall = setTimeout(
      () => finish(() => h.onError('timeout_overall')),
      OVERALL_TIMEOUT_MS,
    );

    // Send the text + kick a response — but only once, and only after the
    // relay has acknowledged our session (or the fallback timer fires). Firing
    // `response.create` before the session is applied is what produced the
    // intermittent "no audio" streams. The first-audio budget starts here, not
    // at connect, so a slow session-ack doesn't eat it.
    const sendPrompt = (): void => {
      if (promptSent) return;
      promptSent = true;
      if (itemTimer) clearTimeout(itemTimer);
      ws.send(
        JSON.stringify({
          type: 'conversation.item.create',
          item: {
            type: 'message',
            role: 'user',
            content: [
              {
                type: 'input_text',
                text: `请逐字朗读下面这段文字，不要说别的：\n${text}`,
              },
            ],
          },
        }),
      );
      ws.send(JSON.stringify({ type: 'response.create' }));
      firstAudio = setTimeout(() => {
        if (!gotAudio) finish(() => h.onError('timeout_first_audio'));
      }, FIRST_AUDIO_TIMEOUT_MS);
    };

    ws.on('open', () => {
      ws.send(
        JSON.stringify({
          type: 'session.update',
          session: {
            type: 'realtime',
            audio: { output: { voice, format: { type: 'audio/pcm', rate: 24000 } } },
            instructions:
              '你是一台日记设备的声音。把用户提供的文本逐字朗读出来，不要添加、改写或回应任何内容。',
          },
        }),
      );
      // Fallback: if the relay never emits a session ack, send anyway.
      itemTimer = setTimeout(sendPrompt, ITEM_DELAY_MS);
    });

    ws.on('message', (data) => {
      let m: { type?: string; delta?: string; error?: { code?: string; message?: string } };
      try {
        m = JSON.parse(data.toString());
      } catch {
        return;
      }
      // Our session.update was applied → now it's safe to ask for the read.
      // (session.created fires first, before the voice/format take effect, so
      // we wait specifically for session.updated.)
      if (m.type === 'session.updated') {
        sendPrompt();
        return;
      }
      if (m.type && /audio\.delta$/.test(m.type) && m.delta) {
        gotAudio = true;
        h.onAudio(m.delta);
        return;
      }
      if (m.type === 'response.done') {
        finish(() => h.onDone());
        return;
      }
      if (m.type === 'error') {
        const code = m.error?.code ?? 'error';
        finish(() => h.onError(`relay:${code}`));
      }
    });

    ws.on('error', (e) => finish(() => h.onError(`ws:${(e as Error).message}`)));
    ws.on('close', () => finish(() => h.onError('closed')));
  });
}
