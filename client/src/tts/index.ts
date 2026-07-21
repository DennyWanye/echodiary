/**
 * TTS wiring (AC-17): everything above this file talks to `ttsProvider`,
 * never to a concrete engine.
 *
 * TODO(relay TTS): the relay's Realtime neural TTS sounds far better than the
 * browser engine but is currently blocked by its Origin allowlist (request
 * filed with the relay admin). When it opens up, add
 * `client/src/tts/relayProvider.ts` implementing the same `TtsProvider`
 * (POST the text to a backend route that proxies the relay and play the
 * returned audio), then swap the single line below:
 *     export const ttsProvider: TtsProvider = relayProvider;
 * with a `webSpeechProvider` fallback when `relayProvider.supported()` is
 * false. No hook, page or component changes are needed.
 */

import type { TtsProvider } from './types';
import { webSpeechProvider } from './webSpeechProvider';

export const ttsProvider: TtsProvider = webSpeechProvider;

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
