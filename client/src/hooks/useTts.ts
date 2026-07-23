/**
 * useTts (AC-13 + AC-17): device voice, driven through the `TtsProvider`
 * interface — this hook never touches `speechSynthesis` itself.
 *
 * Persisted settings (shared by every hook instance through a tiny module
 * store, so the settings panel and the device screen never drift apart):
 * - `echodiary-tts`          'on' (default) | 'off'  — sound switch (AC-13)
 * - `echodiary-voice`        voice profile id, default 'her'  (AC-17)
 * - `echodiary-voice-manual` exact system voiceURI override, '' = none
 *
 * The public contract of v2 (`supported / enabled / toggle / speaking /
 * speak / stop`) is unchanged; everything else is additive.
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  DEFAULT_VOICE_PROFILE_ID,
  getTtsEngine,
  setTtsEngine as setTtsEngineStore,
  subscribeEngine,
  ttsProvider,
  TTS_ENGINES,
  VOICE_PROFILES,
} from '../tts';
import type {
  TtsEngine,
  TtsEngineOption,
  TtsSelection,
  TtsVoiceOption,
  VoiceProfile,
} from '../tts';

const TTS_STORAGE_KEY = 'echodiary-tts';
const VOICE_STORAGE_KEY = 'echodiary-voice';
const VOICE_MANUAL_STORAGE_KEY = 'echodiary-voice-manual';

/* ---------------------------- persisted store ----------------------------- */

export interface TtsSettings {
  enabled: boolean;
  voiceProfileId: string;
  /** '' when no manual override is set. */
  manualVoiceURI: string;
}

function readSettings(): TtsSettings {
  let enabled = true;
  let voiceProfileId = DEFAULT_VOICE_PROFILE_ID;
  let manualVoiceURI = '';
  try {
    enabled = localStorage.getItem(TTS_STORAGE_KEY) !== 'off';
    const v = localStorage.getItem(VOICE_STORAGE_KEY);
    if (v && VOICE_PROFILES.some((p) => p.id === v)) voiceProfileId = v;
    manualVoiceURI = localStorage.getItem(VOICE_MANUAL_STORAGE_KEY) ?? '';
  } catch {
    // private mode / storage disabled → defaults for this session
  }
  return { enabled, voiceProfileId, manualVoiceURI };
}

let settings: TtsSettings = readSettings();
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSettings(): TtsSettings {
  return settings;
}

function writeSettings(patch: Partial<TtsSettings>): void {
  const next = { ...settings, ...patch };
  if (
    next.enabled === settings.enabled &&
    next.voiceProfileId === settings.voiceProfileId &&
    next.manualVoiceURI === settings.manualVoiceURI
  ) {
    return;
  }
  settings = next;
  try {
    localStorage.setItem(TTS_STORAGE_KEY, next.enabled ? 'on' : 'off');
    localStorage.setItem(VOICE_STORAGE_KEY, next.voiceProfileId);
    localStorage.setItem(VOICE_MANUAL_STORAGE_KEY, next.manualVoiceURI);
  } catch {
    // keep the in-memory choice
  }
  for (const l of listeners) l();
}

/* --------------------------------- hook ---------------------------------- */

export interface SpeakOptions {
  /** Bypass the persisted sound switch (explicit user-triggered reads). */
  force?: boolean;
  /** One-off profile override — used by the settings panel's 试听 buttons. */
  voiceProfileId?: string;
  /** One-off manual system voice override (settings preview). */
  manualVoiceURI?: string;
}

export interface UseTtsApi {
  /** The active provider can produce Chinese speech. */
  supported: boolean;
  /** Persisted sound switch (AC-13). */
  enabled: boolean;
  toggle: () => void;
  setEnabled: (on: boolean) => void;
  /** A read started through this hook is currently playing. */
  speaking: boolean;
  /** Read `text` aloud (cancels any previous read). Never throws. */
  speak: (text: string, opts?: SpeakOptions) => void;
  stop: () => void;

  /* --- AC-17 --- */
  /** Available tuned profiles (她/他). */
  profiles: VoiceProfile[];
  /** Selected profile id, persisted. */
  voiceProfile: string;
  setVoiceProfile: (id: string) => void;
  /** Manual system-voice override ('' = follow the profile), persisted. */
  manualVoiceURI: string;
  setManualVoiceURI: (voiceURI: string) => void;
  /** All Chinese system voices for the advanced dropdown. */
  listVoices: () => TtsVoiceOption[];
  /** What would actually be spoken with the current (or given) selection. */
  describe: (profileId?: string) => TtsSelection | null;

  /* --- engine choice (realtime / one-shot neural / browser), persisted --- */
  engines: TtsEngineOption[];
  ttsEngine: TtsEngine;
  setTtsEngine: (engine: TtsEngine) => void;
}

export function useTts(): UseTtsApi {
  const persisted = useSyncExternalStore(subscribe, getSettings, getSettings);
  const ttsEngine = useSyncExternalStore(
    subscribeEngine,
    getTtsEngine,
    getTtsEngine,
  );
  const [speaking, setSpeaking] = useState(false);
  /** Chrome fills the voice list asynchronously — re-render when it lands. */
  const [voicesTick, setVoicesTick] = useState(0);
  /** Guards stale resolutions from reads that were cancelled/superseded. */
  const tokenRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const onChange = () => setVoicesTick((t) => t + 1);
    try {
      window.speechSynthesis.addEventListener('voiceschanged', onChange);
    } catch {
      return;
    }
    return () => {
      try {
        window.speechSynthesis.removeEventListener('voiceschanged', onChange);
      } catch {
        // torn down
      }
    };
  }, []);

  const supported = useMemo(
    () => ttsProvider.supported(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [voicesTick],
  );

  const stop = useCallback(() => {
    tokenRef.current += 1;
    setSpeaking(false);
    ttsProvider.stop();
  }, []);

  const speak = useCallback((text: string, opts?: SpeakOptions) => {
    if (text.trim() === '') return;
    // Read the live store (not a captured render value) so long-lived
    // closures in the send pipeline never act on a stale switch.
    const current = getSettings();
    if (!opts?.force && !current.enabled) return;
    if (!ttsProvider.supported()) return;

    const token = (tokenRef.current += 1);
    setSpeaking(true);
    void Promise.resolve(
      ttsProvider.speak(text, {
        voiceProfileId: opts?.voiceProfileId ?? current.voiceProfileId,
        // A one-off profile preview (试听) ignores the manual override.
        manualVoiceURI:
          opts?.manualVoiceURI ??
          (opts?.voiceProfileId ? '' : current.manualVoiceURI),
      }),
    )
      .catch(() => undefined)
      .then(() => {
        if (mountedRef.current && tokenRef.current === token) setSpeaking(false);
      });
  }, []);

  const setEnabled = useCallback(
    (on: boolean) => {
      writeSettings({ enabled: on });
      if (!on) stop();
    },
    [stop],
  );

  const toggle = useCallback(() => {
    setEnabled(!getSettings().enabled);
  }, [setEnabled]);

  const setVoiceProfile = useCallback((id: string) => {
    writeSettings({ voiceProfileId: id });
  }, []);

  const setManualVoiceURI = useCallback((voiceURI: string) => {
    writeSettings({ manualVoiceURI: voiceURI });
  }, []);

  const listVoices = useCallback(
    () => ttsProvider.listVoices?.() ?? [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [voicesTick],
  );

  const describe = useCallback(
    (profileId?: string): TtsSelection | null => {
      if (!ttsProvider.describe) return null;
      const current = getSettings();
      return ttsProvider.describe({
        voiceProfileId: profileId ?? current.voiceProfileId,
        manualVoiceURI: profileId ? '' : current.manualVoiceURI,
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [voicesTick, persisted],
  );

  // Leaving the page stops the read (AC-13).
  useEffect(() => stop, [stop]);

  return {
    supported,
    enabled: persisted.enabled,
    toggle,
    setEnabled,
    speaking,
    speak,
    stop,
    profiles: VOICE_PROFILES,
    voiceProfile: persisted.voiceProfileId,
    setVoiceProfile,
    manualVoiceURI: persisted.manualVoiceURI,
    setManualVoiceURI,
    listVoices,
    describe,
    engines: TTS_ENGINES,
    ttsEngine,
    setTtsEngine: setTtsEngineStore,
  };
}
