/**
 * TTS wiring (AC-17): everything above this file talks to `ttsProvider`,
 * never to a concrete engine.
 *
 * Two engines now exist behind the same `TtsProvider` contract:
 *   - `relayProvider`     — the relay's neural Realtime TTS (Serena / Ethan),
 *                           streamed through the backend gateway. Best sound.
 *   - `webSpeechProvider` — the browser `speechSynthesis` engine. Always local.
 *
 * `ttsProvider` below is a thin composite: it uses the relay whenever its
 * capability probe (GET /api/tts/status) reports realtime is up, and otherwise
 * falls back to the browser engine — so the device always speaks, and no hook,
 * page, or component has to know which engine is live. The manual system-voice
 * dropdown and per-voice describe stay routed to whichever engine is active.
 */

import type { TtsProvider, TtsSelection, TtsSpeakOptions } from './types';
import { relayProvider } from './relayProvider';
import { webSpeechProvider } from './webSpeechProvider';

/** The engine that should handle a read right now. */
function active(): TtsProvider {
  return relayProvider.supported() ? relayProvider : webSpeechProvider;
}

export const ttsProvider: TtsProvider = {
  id: 'composite',
  label: '设备语音',

  supported(): boolean {
    return relayProvider.supported() || webSpeechProvider.supported();
  },

  speak(text: string, opts: TtsSpeakOptions): Promise<void> | void {
    return active().speak(text, opts);
  },

  stop(): void {
    // Stop both — whichever was mid-read gets cut, the other is a no-op.
    relayProvider.stop();
    webSpeechProvider.stop();
  },

  isSpeaking(): boolean {
    return relayProvider.isSpeaking() || webSpeechProvider.isSpeaking();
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
