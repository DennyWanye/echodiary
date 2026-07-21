/**
 * TTS provider contract (AC-17).
 *
 * The UI and every caller talk to this interface only — never to
 * `window.speechSynthesis` directly. Today the single implementation is the
 * browser engine (`webSpeechProvider`); once the relay's neural Realtime TTS
 * is allowed through its Origin allowlist we add a `relayProvider` with the
 * same shape and swap the export in `tts/index.ts`. No caller changes.
 */

/** One concrete system voice, as offered in the "advanced" manual dropdown. */
export interface TtsVoiceOption {
  /** Stable id used for persistence (`SpeechSynthesisVoice.voiceURI`). */
  voiceURI: string;
  name: string;
  lang: string;
}

/**
 * A tuned voice persona ("她 / 他"): an ordered list of system-voice name
 * fragments plus the prosody that makes it sound like that character.
 */
export interface VoiceProfile {
  id: string;
  /** Shown on the picker card, e.g. "她 · 温柔知性". */
  label: string;
  /** One-line description of the intended character. */
  desc: string;
  /** Voice-name fragments in priority order; first zh match wins. */
  candidates: string[];
  rate: number;
  pitch: number;
}

export interface TtsSpeakOptions {
  /** Which tuned profile to read with (`VoiceProfile.id`). */
  voiceProfileId: string;
  /**
   * Manual override: an exact `voiceURI` picked by the user in the advanced
   * dropdown. Wins over the profile's `candidates`; rate/pitch still come
   * from the profile.
   */
  manualVoiceURI?: string;
}

/** What a provider would actually use for a given selection (debug / UI copy). */
export interface TtsSelection {
  voiceName: string | null;
  voiceURI: string | null;
  lang: string | null;
  rate: number;
  pitch: number;
  profileId: string;
  /** true when the manual override supplied the voice. */
  manual: boolean;
}

export interface TtsProvider {
  id: string;
  label: string;
  /** This provider can actually produce Chinese speech right now. */
  supported(): boolean;
  /**
   * Read `text` aloud, cancelling any previous read. Resolves when the read
   * ends — normally, on error, or because `stop()` cancelled it. Never
   * rejects: a broken engine degrades to silence (AC-13).
   */
  speak(text: string, opts: TtsSpeakOptions): Promise<void> | void;
  stop(): void;
  isSpeaking(): boolean;
  /** All Chinese voices this provider can offer for manual selection. */
  listVoices?(): TtsVoiceOption[];
  /** Resolve a selection without speaking (used by the settings UI + tests). */
  describe?(opts: TtsSpeakOptions): TtsSelection;
}
