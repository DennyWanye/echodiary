/**
 * Relay Realtime-TTS provider (AC-17, "直连 realtime 语音").
 *
 * Plays the relay's neural voices (Serena / Ethan …) by streaming PCM16 from
 * the backend gateway (`GET /api/tts`) and feeding it to Web Audio. The browser
 * can't reach the relay directly (its Origin allowlist rejects localhost), so
 * every byte comes through our own server.
 *
 * Same `TtsProvider` shape as `webSpeechProvider`, so `tts/index.ts` swaps
 * between them with no caller changes. The two tuned personas map onto relay
 * voices: her → Serena (mature, warm), him → Ethan (deep, magnetic).
 *
 * Audio format from the gateway: signed little-endian PCM16, 24 kHz, mono,
 * each SSE `audio` frame base64-encoded. We decode to Float32 and schedule the
 * chunks back-to-back on one AudioContext cursor so playback is gapless.
 */

import type {
  TtsProvider,
  TtsSelection,
  TtsSpeakOptions,
  TtsVoiceOption,
} from './types';
import { webSpeechProvider } from './webSpeechProvider';

const STATUS_URL = '/api/tts/status';
const STREAM_URL = '/api/tts';
const SAMPLE_RATE = 24000;

/** Tuned persona id → relay voice. Falls back to the default voice. */
const PROFILE_TO_VOICE: Record<string, string> = { her: 'Serena', him: 'Harvey' };
const DEFAULT_RELAY_VOICE = 'Serena';

/** The relay's full 11-voice roster (2026-07-23), for the manual dropdown. */
const RELAY_VOICES: Array<{ voice: string; label: string }> = [
  { voice: 'Serena', label: 'Serena · 成熟女声' },
  { voice: 'Harvey', label: 'Harvey · 低沉沉稳男声' },
  { voice: 'Maia', label: 'Maia · 温暖知性女声' },
  { voice: 'Ethan', label: 'Ethan · 青年男声' },
  { voice: 'Tina', label: 'Tina · 温暖女声' },
  { voice: 'Momo', label: 'Momo · 活泼女声' },
  { voice: 'Dylan', label: 'Dylan · 北京口音' },
  { voice: 'Sunny', label: 'Sunny · 四川口音' },
  { voice: 'Cindy', label: 'Cindy' },
  { voice: 'Jennifer', label: 'Jennifer' },
  { voice: 'Ryan', label: 'Ryan' },
];

function voiceForProfile(profileId: string | undefined): string {
  return PROFILE_TO_VOICE[profileId ?? ''] ?? DEFAULT_RELAY_VOICE;
}

/* ----------------------- capability probe (cached) ------------------------ */

/** null = not probed yet; the probe runs once at module load. */
let realtimeAvailable: boolean | null = null;

function audioContextCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  return (
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext ??
    null
  );
}

async function probe(): Promise<void> {
  if (!audioContextCtor()) {
    realtimeAvailable = false;
    return;
  }
  try {
    const res = await fetch(STATUS_URL);
    if (!res.ok) {
      realtimeAvailable = false;
      return;
    }
    const body = (await res.json()) as { realtime?: boolean };
    realtimeAvailable = body.realtime === true;
  } catch {
    realtimeAvailable = false;
  }
}
// Kick the probe as soon as the module loads; by the time the first AI reply is
// ready (seconds later) it has resolved. Until then supported() reports false
// and the composite in index.ts uses the browser engine.
void probe();

/* ------------------------------ audio engine ------------------------------ */

let ctx: AudioContext | null = null;
/** Sources scheduled for the in-flight read, so stop() can cut them. */
let scheduled: AudioBufferSourceNode[] = [];
/** AudioContext-time cursor where the next chunk should start. */
let nextStartAt = 0;
let speaking = false;
/** Aborts the in-flight SSE fetch. */
let currentAbort: AbortController | null = null;
/** Resolves the in-flight speak() promise exactly once. */
let currentSettle: (() => void) | null = null;

function getCtx(): AudioContext | null {
  const Ctor = audioContextCtor();
  if (!Ctor) return null;
  if (!ctx) ctx = new Ctor();
  return ctx;
}

/** base64 PCM16 (LE, mono) → an AudioBuffer at 24 kHz. */
function pcm16ToBuffer(context: AudioContext, base64: string): AudioBuffer | null {
  let binary: string;
  try {
    binary = atob(base64);
  } catch {
    return null;
  }
  const bytes = binary.length;
  if (bytes < 2) return null;
  const frames = bytes >> 1; // 2 bytes per sample
  const buffer = context.createBuffer(1, frames, SAMPLE_RATE);
  const channel = buffer.getChannelData(0);
  for (let i = 0; i < frames; i++) {
    const lo = binary.charCodeAt(i * 2) & 0xff;
    const hi = binary.charCodeAt(i * 2 + 1) & 0xff;
    let sample = (hi << 8) | lo;
    if (sample >= 0x8000) sample -= 0x10000; // sign-extend
    channel[i] = sample / 32768;
  }
  return buffer;
}

function enqueueChunk(base64: string): void {
  const context = getCtx();
  if (!context) return;
  const buffer = pcm16ToBuffer(context, base64);
  if (!buffer) return;
  const src = context.createBufferSource();
  src.buffer = buffer;
  src.connect(context.destination);
  // First chunk: start a hair in the future so scheduling never lands in the
  // past. Later chunks chain off the running cursor for gapless playback.
  const now = context.currentTime;
  if (nextStartAt < now) nextStartAt = now + 0.03;
  src.start(nextStartAt);
  nextStartAt += buffer.duration;
  scheduled.push(src);
  src.onended = () => {
    scheduled = scheduled.filter((s) => s !== src);
  };
}

function settle(): void {
  const done = currentSettle;
  currentSettle = null;
  speaking = false;
  done?.();
}

function teardown(): void {
  for (const s of scheduled) {
    try {
      s.onended = null;
      s.stop();
    } catch {
      // already stopped
    }
  }
  scheduled = [];
  nextStartAt = 0;
}

/* -------------------------------- provider -------------------------------- */

/** Parse SSE blocks, enqueue any audio, and report how many chunks it played. */
function parseSseAndPlay(
  chunk: string,
  onEnded: () => void,
): number {
  let audio = 0;
  // Blocks are separated by a blank line; a block is `event: X` + `data: Y`.
  for (const block of chunk.split('\n\n')) {
    if (!block.trim()) continue;
    let event = 'message';
    let data = '';
    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) data += line.slice(5).trim();
    }
    if (event === 'audio' && data) {
      enqueueChunk(data);
      audio++;
    } else if (event === 'done' || event === 'error') {
      onEnded();
    }
  }
  return audio;
}

export const relayProvider: TtsProvider = {
  id: 'relay-realtime',
  label: '神经语音',

  supported(): boolean {
    return realtimeAvailable === true;
  },

  listVoices(): TtsVoiceOption[] {
    return RELAY_VOICES.map((v) => ({
      voiceURI: v.voice,
      name: v.label,
      lang: 'zh-CN',
    }));
  },

  describe(opts: TtsSpeakOptions): TtsSelection {
    const voice = voiceForProfile(opts.voiceProfileId);
    return {
      voiceName: voice,
      voiceURI: voice,
      lang: 'zh-CN',
      rate: 1,
      pitch: 1,
      profileId: opts.voiceProfileId ?? 'her',
      manual: false,
    };
  },

  isSpeaking(): boolean {
    return speaking;
  },

  speak(text: string, opts: TtsSpeakOptions): Promise<void> {
    return new Promise<void>((resolve) => {
      const body = text.trim();
      if (body === '' || realtimeAvailable !== true) {
        resolve();
        return;
      }

      // One read at a time — cancel the previous, settle its promise.
      this.stop();

      const context = getCtx();
      if (!context) {
        resolve();
        return;
      }
      void context.resume().catch(() => undefined);

      speaking = true;
      currentSettle = resolve;
      nextStartAt = 0;

      const voice = voiceForProfile(opts.voiceProfileId);
      const url = `${STREAM_URL}?text=${encodeURIComponent(body)}&voice=${encodeURIComponent(voice)}`;
      const abort = new AbortController();
      currentAbort = abort;

      let audioCount = 0;

      (async () => {
        try {
          const res = await fetch(url, { signal: abort.signal });
          if (!res.ok || !res.body) return;
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';
          let ended = false;
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            // Keep the last (possibly partial) block in the buffer.
            const lastBreak = buffer.lastIndexOf('\n\n');
            if (lastBreak === -1) continue;
            const ready = buffer.slice(0, lastBreak + 2);
            buffer = buffer.slice(lastBreak + 2);
            audioCount += parseSseAndPlay(ready, () => {
              ended = true;
            });
            if (ended) break;
          }
          if (buffer.trim()) {
            audioCount += parseSseAndPlay(buffer, () => undefined);
          }
        } catch {
          // aborted or network error — treated as a silent end
        } finally {
          if (currentAbort !== abort) return; // superseded by a newer read/stop
          currentAbort = null;

          // The relay produced no audio (cold-start miss / transient error):
          // don't leave the device mute — read this line with the browser
          // engine instead. AC-13's "device always speaks" holds either way.
          if (audioCount === 0) {
            void Promise.resolve(webSpeechProvider.speak(body, opts))
              .catch(() => undefined)
              .then(() => settle());
            return;
          }

          // Hold "responding" until the scheduled audio has actually finished.
          const remaining = Math.max(0, nextStartAt - (context.currentTime || 0));
          window.setTimeout(
            () => settle(),
            Math.min(remaining * 1000 + 120, 60_000),
          );
        }
      })();
    });
  },

  stop(): void {
    currentAbort?.abort();
    currentAbort = null;
    teardown();
    // A fallback read may be in flight on the browser engine — cut it too.
    webSpeechProvider.stop();
    settle();
  },
};
