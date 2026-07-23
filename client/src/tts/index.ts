/**
 * TTS wiring (AC-17): everything above this file talks to `ttsProvider`,
 * never to a concrete engine.
 *
 * Three engines now live behind one `TtsProvider` contract:
 *   - `relayProvider`     — relay Realtime neural TTS (WSS stream, Serena/Harvey).
 *                           Most natural, sentence-streamed. Costs per second.
 *   - `speechProvider`    — relay one-shot TTS (/v1/audio/speech, CosyVoice).
 *                           Neural but non-realtime: whole reply in one blob,
 *                           faster + cheaper (per character).
 *   - `webSpeechProvider` — browser `speechSynthesis`. Offline, instant, free.
 *
 * The user picks the engine in settings (persisted). `ttsProvider` below is a
 * composite that routes to the chosen engine when it's usable, and otherwise
 * falls back through realtime → speech → browser to the first that is — so the
 * device always speaks and no hook/page/component knows which engine is live.
 */

import type { TtsProvider, TtsSelection, TtsSpeakOptions } from './types';
import { relayProvider } from './relayProvider';
import { speechProvider } from './speechProvider';
import { webSpeechProvider } from './webSpeechProvider';

/* ------------------------- engine choice (persisted) ---------------------- */

export type TtsEngine = 'realtime' | 'speech' | 'browser';

export interface TtsEngineOption {
  id: TtsEngine;
  label: string;
  desc: string;
}

export const TTS_ENGINES: TtsEngineOption[] = [
  { id: 'realtime', label: '实时神经', desc: '逐句流式，最自然（中转站 Realtime）' },
  { id: 'speech', label: '一次性神经', desc: '整句念出，更快更省（中转站 CosyVoice）' },
  { id: 'browser', label: '浏览器语音', desc: '即时·离线·免费，音色偏机械' },
];

const ENGINE_STORAGE_KEY = 'echodiary-tts-engine';
const DEFAULT_ENGINE: TtsEngine = 'realtime';

function readEngine(): TtsEngine {
  try {
    const v = localStorage.getItem(ENGINE_STORAGE_KEY);
    if (v === 'realtime' || v === 'speech' || v === 'browser') return v;
  } catch {
    // storage disabled → default for this session
  }
  return DEFAULT_ENGINE;
}

let engine: TtsEngine = readEngine();
const engineListeners = new Set<() => void>();

export function subscribeEngine(listener: () => void): () => void {
  engineListeners.add(listener);
  return () => {
    engineListeners.delete(listener);
  };
}

export function getTtsEngine(): TtsEngine {
  return engine;
}

export function setTtsEngine(next: TtsEngine): void {
  if (next === engine) return;
  engine = next;
  try {
    localStorage.setItem(ENGINE_STORAGE_KEY, next);
  } catch {
    // keep the in-memory choice
  }
  for (const l of engineListeners) l();
}

/* ------------------------------- composite -------------------------------- */

const BY_ID: Record<TtsEngine, TtsProvider> = {
  realtime: relayProvider,
  speech: speechProvider,
  browser: webSpeechProvider,
};
/** Fallback preference when the chosen engine isn't usable right now. */
const FALLBACK_ORDER: TtsEngine[] = ['realtime', 'speech', 'browser'];

/** The engine that should handle a read right now (chosen, else best usable). */
function active(): TtsProvider {
  const chosen = BY_ID[engine];
  if (chosen.supported()) return chosen;
  for (const id of FALLBACK_ORDER) {
    if (BY_ID[id].supported()) return BY_ID[id];
  }
  return webSpeechProvider;
}

export const ttsProvider: TtsProvider = {
  id: 'composite',
  label: '设备语音',

  supported(): boolean {
    return (
      relayProvider.supported() ||
      speechProvider.supported() ||
      webSpeechProvider.supported()
    );
  },

  speak(text: string, opts: TtsSpeakOptions): Promise<void> | void {
    return active().speak(text, opts);
  },

  stop(): void {
    // Stop all — whichever was mid-read gets cut, the others are no-ops.
    relayProvider.stop();
    speechProvider.stop();
    webSpeechProvider.stop();
  },

  isSpeaking(): boolean {
    return (
      relayProvider.isSpeaking() ||
      speechProvider.isSpeaking() ||
      webSpeechProvider.isSpeaking()
    );
  },

  listVoices() {
    return active().listVoices?.() ?? [];
  },

  describe(opts: TtsSpeakOptions): TtsSelection {
    return (
      active().describe?.(opts) ??
      webSpeechProvider.describe?.(opts) ?? {
        voiceName: null,
        voiceURI: null,
        lang: null,
        rate: 1,
        pitch: 1,
        profileId: opts.voiceProfileId ?? 'her',
        manual: false,
      }
    );
  },
};

export {
  DEFAULT_VOICE_PROFILE_ID,
  VOICE_PROFILES,
  getVoiceProfile,
} from './webSpeechProvider';
export type {
  TtsProvider,
  TtsSelection,
  TtsSpeakOptions,
  TtsVoiceOption,
  VoiceProfile,
} from './types';

// Dev-only handle so the browser console (and our acceptance runs) can assert
// which system voice a profile actually resolves to.
if (import.meta.env.DEV && typeof window !== 'undefined') {
  (window as unknown as Record<string, unknown>).__echoTts = ttsProvider;
}
