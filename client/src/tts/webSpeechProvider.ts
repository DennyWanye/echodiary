/**
 * Browser speechSynthesis provider (AC-17).
 *
 * Two tuned Chinese profiles, matched against the system voice list by name
 * fragment. Matching rule: walk `candidates` in order and take the first voice
 * whose `name` contains the fragment AND whose `lang` starts with "zh"; if none
 * match, fall back to any zh voice; if there is no zh voice at all the provider
 * reports `supported() === false` and stays silent.
 *
 * Prosody notes (tuned by ear on macOS Chrome):
 * - her: slightly slow + slightly low → 从容、成熟，不像播报腔。
 * - him: clearly lowered pitch → 低沉，因为 macOS 中文男声本身偏亮。
 */

import type {
  TtsProvider,
  TtsSelection,
  TtsSpeakOptions,
  TtsVoiceOption,
  VoiceProfile,
} from './types';

export const DEFAULT_VOICE_PROFILE_ID = 'her';

export const VOICE_PROFILES: VoiceProfile[] = [
  {
    id: 'her',
    label: '她 · 温柔知性',
    desc: '语速略慢、音高略低，像深夜里安静听你说话的朋友',
    // macOS zh voices, priority order (verified present on the demo machine).
    candidates: ['美嘉', 'Sandy', 'Shelley', '婷婷'],
    rate: 0.94,
    pitch: 0.92,
  },
  {
    id: 'him',
    label: '他 · 沉稳',
    desc: '压低音高、放慢语速，克制不煽情的陪伴感',
    candidates: ['Reed', 'Eddy', 'Rocko', 'Grandpa'],
    rate: 0.9,
    pitch: 0.72,
  },
];

export function getVoiceProfile(id: string | undefined): VoiceProfile {
  return (
    VOICE_PROFILES.find((p) => p.id === id) ??
    VOICE_PROFILES.find((p) => p.id === DEFAULT_VOICE_PROFILE_ID) ??
    VOICE_PROFILES[0]
  );
}

function synthesisAvailable(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.SpeechSynthesisUtterance === 'function'
  );
}

function allVoices(): SpeechSynthesisVoice[] {
  if (!synthesisAvailable()) return [];
  try {
    return window.speechSynthesis.getVoices();
  } catch {
    return [];
  }
}

function isChinese(v: SpeechSynthesisVoice): boolean {
  return v.lang.toLowerCase().startsWith('zh');
}

function pickVoice(
  profile: VoiceProfile,
  manualVoiceURI?: string,
): { voice: SpeechSynthesisVoice | null; manual: boolean } {
  const voices = allVoices();
  if (voices.length === 0) return { voice: null, manual: false };

  if (manualVoiceURI) {
    const exact = voices.find((v) => v.voiceURI === manualVoiceURI);
    if (exact) return { voice: exact, manual: true };
    // Stale override (voice uninstalled / different browser) → fall through.
  }

  for (const fragment of profile.candidates) {
    const hit = voices.find((v) => isChinese(v) && v.name.includes(fragment));
    if (hit) return { voice: hit, manual: false };
  }
  return { voice: voices.find(isChinese) ?? null, manual: false };
}

/* --------------------------- module-local state -------------------------- */

let currentUtterance: SpeechSynthesisUtterance | null = null;
let currentSettle: (() => void) | null = null;

/** Resolve the in-flight read's promise exactly once and drop our handle. */
function settleCurrent(): void {
  const settle = currentSettle;
  currentUtterance = null;
  currentSettle = null;
  settle?.();
}

/* -------------------------------- provider -------------------------------- */

export const webSpeechProvider: TtsProvider = {
  id: 'web-speech',
  label: '浏览器语音',

  supported(): boolean {
    if (!synthesisAvailable()) return false;
    const voices = allVoices();
    // Chrome loads the voice list asynchronously: an empty list means "not
    // known yet", not "no Chinese voice" — stay supported and re-check after
    // the `voiceschanged` event (the hook re-renders on it).
    if (voices.length === 0) return true;
    return voices.some(isChinese);
  },

  listVoices(): TtsVoiceOption[] {
    return allVoices()
      .filter(isChinese)
      .map((v) => ({ voiceURI: v.voiceURI, name: v.name, lang: v.lang }));
  },

  describe(opts: TtsSpeakOptions): TtsSelection {
    const profile = getVoiceProfile(opts.voiceProfileId);
    const { voice, manual } = pickVoice(profile, opts.manualVoiceURI);
    return {
      voiceName: voice?.name ?? null,
      voiceURI: voice?.voiceURI ?? null,
      lang: voice?.lang ?? null,
      rate: profile.rate,
      pitch: profile.pitch,
      profileId: profile.id,
      manual,
    };
  },

  isSpeaking(): boolean {
    return currentUtterance !== null;
  },

  speak(text: string, opts: TtsSpeakOptions): Promise<void> {
    return new Promise<void>((resolve) => {
      if (!this.supported() || text.trim() === '') {
        resolve();
        return;
      }
      try {
        const synth = window.speechSynthesis;
        // One voice at a time: cancelling fires the previous utterance's
        // onend, so settle it ourselves first to keep promises 1:1.
        settleCurrent();
        synth.cancel();

        const profile = getVoiceProfile(opts.voiceProfileId);
        const { voice } = pickVoice(profile, opts.manualVoiceURI);
        const u = new SpeechSynthesisUtterance(text);
        u.lang = voice?.lang ?? 'zh-CN';
        u.rate = profile.rate;
        u.pitch = profile.pitch;
        if (voice) u.voice = voice;
        const done = () => {
          if (currentUtterance === u) settleCurrent();
        };
        u.onend = done;
        u.onerror = done;

        currentUtterance = u;
        currentSettle = resolve;
        synth.speak(u);
      } catch {
        // Silent degrade — a misbehaving engine must never crash the device.
        currentUtterance = null;
        currentSettle = null;
        resolve();
      }
    });
  },

  stop(): void {
    settleCurrent();
    if (!synthesisAvailable()) return;
    try {
      window.speechSynthesis.cancel();
    } catch {
      // already torn down
    }
  },
};
