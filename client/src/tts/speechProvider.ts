/**
 * One-shot neural TTS provider (AC-17, "非 realtime 语音").
 *
 * Plays the relay's CosyVoice voices via the backend's `GET /api/tts/speak`,
 * which proxies `POST /v1/audio/speech` and returns a whole MP3. No WSS, no
 * streaming — one request, one blob, played through an `<audio>` element. It's
 * the cheaper / lower-latency engine the settings panel offers alongside the
 * Realtime one.
 *
 * CosyVoice's voice namespace is its own (NOT the Realtime Serena/Harvey set):
 * her → longanwen_v3 (知性女), him → longcheng_v3 (沉稳男). Same `TtsProvider`
 * shape as the other engines so `tts/index.ts` can slot it in interchangeably.
 */

import type {
  TtsProvider,
  TtsSelection,
  TtsSpeakOptions,
  TtsVoiceOption,
} from './types';

const STATUS_URL = '/api/tts/status';
const SPEAK_URL = '/api/tts/speak';

/** Tuned persona id → CosyVoice voice. */
const PROFILE_TO_VOICE: Record<string, string> = {
  her: 'longanwen_v3',
  him: 'longcheng_v3',
};
const DEFAULT_SPEECH_VOICE = 'longanwen_v3';

const SPEECH_VOICES: Array<{ voice: string; label: string }> = [
  { voice: 'longanwen_v3', label: 'longanwen · 优雅知性女' },
  { voice: 'longcheng_v3', label: 'longcheng · 沉稳男' },
];

function voiceForProfile(profileId: string | undefined): string {
  return PROFILE_TO_VOICE[profileId ?? ''] ?? DEFAULT_SPEECH_VOICE;
}

/* ----------------------- capability probe (cached) ------------------------ */

let speechAvailable: boolean | null = null;

async function probe(): Promise<void> {
  if (typeof window === 'undefined' || typeof Audio !== 'function') {
    speechAvailable = false;
    return;
  }
  try {
    const res = await fetch(STATUS_URL);
    if (!res.ok) {
      speechAvailable = false;
      return;
    }
    const body = (await res.json()) as { speech?: boolean };
    speechAvailable = body.speech === true;
  } catch {
    speechAvailable = false;
  }
}
void probe();

/* ------------------------------- playback --------------------------------- */

let current: HTMLAudioElement | null = null;
let currentUrl: string | null = null;
let currentSettle: (() => void) | null = null;

function cleanup(): void {
  if (currentUrl) {
    URL.revokeObjectURL(currentUrl);
    currentUrl = null;
  }
  current = null;
}

function settle(): void {
  const done = currentSettle;
  currentSettle = null;
  done?.();
}

/* -------------------------------- provider -------------------------------- */

export const speechProvider: TtsProvider = {
  id: 'relay-speech',
  label: '一次性神经语音',

  supported(): boolean {
    return speechAvailable === true;
  },

  listVoices(): TtsVoiceOption[] {
    return SPEECH_VOICES.map((v) => ({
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
    return current !== null;
  },

  speak(text: string, opts: TtsSpeakOptions): Promise<void> {
    return new Promise<void>((resolve) => {
      const body = text.trim();
      if (body === '' || speechAvailable !== true) {
        resolve();
        return;
      }
      // One read at a time.
      this.stop();
      currentSettle = resolve;

      const voice = voiceForProfile(opts.voiceProfileId);
      const url = `${SPEAK_URL}?text=${encodeURIComponent(body)}&voice=${encodeURIComponent(voice)}&format=mp3`;

      (async () => {
        try {
          const res = await fetch(url);
          if (!res.ok) {
            settle();
            return;
          }
          const blob = await res.blob();
          const objectUrl = URL.createObjectURL(blob);
          const audio = new Audio(objectUrl);
          current = audio;
          currentUrl = objectUrl;
          const end = () => {
            if (current === audio) {
              cleanup();
              settle();
            }
          };
          audio.onended = end;
          audio.onerror = end;
          await audio.play().catch(() => {
            // autoplay blocked or decode failed — degrade to silence
            end();
          });
        } catch {
          cleanup();
          settle();
        }
      })();
    });
  },

  stop(): void {
    if (current) {
      try {
        current.pause();
        current.onended = null;
        current.onerror = null;
      } catch {
        // already gone
      }
    }
    cleanup();
    settle();
  },
};
