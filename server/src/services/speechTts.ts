/**
 * One-shot neural TTS via the relay's OpenAI-compatible `POST /v1/audio/speech`
 * (2026-07-23 relay update). Upstream is Alibaba CosyVoice v3 Flash — a
 * different model from the Realtime omni voices, so its voice-id namespace is
 * separate (CosyVoice ids like `longanwen_v3`, NOT `Serena`/`Harvey`).
 *
 * Cheaper (per-character) and lower-latency than opening a Realtime WSS for a
 * plain read-aloud, which is exactly what the device does with the AI's reply —
 * so this is the "非 realtime" engine the settings panel can switch to.
 *
 * Returns the whole audio blob (mp3 by default); the route streams it back and
 * the browser plays it in one shot. No WSS, no streaming, no Origin dance.
 */

import { env } from '../env.js';

const SPEECH_MODEL = 'ali-cosyvoice-v3-flash';
/** CosyVoice default (优雅知性女) — the relay's own default for this endpoint. */
export const DEFAULT_SPEECH_VOICE = 'longanwen_v3';
/** Per-request input ceiling enforced upstream. */
const MAX_INPUT_CHARS = 2000;

/** Same creds/mock gate as Realtime — both live on the relay. */
export function speechConfigured(): boolean {
  return Boolean(env.OPENAI_BASE_URL && env.OPENAI_API_KEY && !env.LLM_MOCK);
}

export interface SpeechResult {
  ok: boolean;
  /** Present on success. */
  body?: Buffer;
  contentType?: string;
  /** Present on failure — upstream/HTTP detail for the route to forward. */
  status?: number;
  error?: string;
}

export async function synthesizeOnce(
  text: string,
  voice: string,
  format: string,
): Promise<SpeechResult> {
  const input = text.slice(0, MAX_INPUT_CHARS);
  try {
    const res = await fetch(`${env.OPENAI_BASE_URL}/v1/audio/speech`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.OPENAI_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: SPEECH_MODEL,
        voice,
        input,
        response_format: format,
      }),
    });
    if (!res.ok) {
      // The relay forwards CosyVoice's 400 (e.g. invalid voice) as text.
      const detail = await res.text().catch(() => '');
      return { ok: false, status: res.status, error: detail.slice(0, 300) };
    }
    const ab = await res.arrayBuffer();
    return {
      ok: true,
      body: Buffer.from(ab),
      contentType: res.headers.get('content-type') ?? 'audio/mpeg',
    };
  } catch (err) {
    return { ok: false, status: 502, error: (err as Error).message };
  }
}
