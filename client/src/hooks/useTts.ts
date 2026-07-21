/**
 * useTts (AC-13): window.speechSynthesis wrapper.
 *
 * - Voice pick: first zh-* voice if any (re-picked after `voiceschanged`,
 *   since Chrome loads voices async); otherwise the utterance ships without
 *   an explicit voice and lang 'zh-CN' lets the engine choose. No Chinese
 *   voice available at all → still speaks with whatever the engine does with
 *   zh-CN text, or silently does nothing if unsupported (never throws).
 * - rate 1.05, per spec.
 * - Toggle persisted under localStorage `echodiary-tts` ('on' default | 'off').
 * - speak() while disabled is a no-op; toggling off mid-read stops playback.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

const TTS_STORAGE_KEY = 'echodiary-tts';

function readEnabled(): boolean {
  try {
    return localStorage.getItem(TTS_STORAGE_KEY) !== 'off';
  } catch {
    return true;
  }
}

export interface UseTtsApi {
  /** speechSynthesis exists in this browser. */
  supported: boolean;
  /** Persisted user toggle (AC-13 sound switch). */
  enabled: boolean;
  toggle: () => void;
  /** An utterance started by this hook is currently playing. */
  speaking: boolean;
  /**
   * Read `text` aloud (cancels any previous read). No-op when unsupported or
   * empty; also gated by the persisted switch unless `force` (explicit
   * user-requested reads, e.g. the weekly letter's 朗读 button).
   */
  speak: (text: string, opts?: { force?: boolean }) => void;
  /** Stop playback immediately. */
  stop: () => void;
}

export function useTts(): UseTtsApi {
  const supported = useMemo(
    () =>
      typeof window !== 'undefined' &&
      'speechSynthesis' in window &&
      typeof window.SpeechSynthesisUtterance === 'function',
    [],
  );
  const [enabled, setEnabled] = useState(readEnabled);
  const [speaking, setSpeaking] = useState(false);
  const voiceRef = useRef<SpeechSynthesisVoice | null>(null);
  /** The utterance we own; guards stale onend events from cancelled reads. */
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);

  // Pick a Chinese voice now and again after the async voice list arrives.
  useEffect(() => {
    if (!supported) return;
    const synth = window.speechSynthesis;
    const pick = () => {
      const voices = synth.getVoices();
      voiceRef.current =
        voices.find((v) => v.lang.toLowerCase().startsWith('zh')) ?? null;
    };
    pick();
    synth.addEventListener('voiceschanged', pick);
    return () => synth.removeEventListener('voiceschanged', pick);
  }, [supported]);

  const stop = useCallback(() => {
    utteranceRef.current = null;
    setSpeaking(false);
    if (supported) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // silent degrade (AC-13)
      }
    }
  }, [supported]);

  const speak = useCallback(
    (text: string, opts?: { force?: boolean }) => {
      if (!supported || text.trim() === '') return;
      // Persisted switch gates passive auto-reads; explicit reads bypass it.
      // (Read from storage, not state, so long-lived closures never go stale.)
      if (!opts?.force && !readEnabled()) return;
      try {
        const synth = window.speechSynthesis;
        synth.cancel(); // one voice at a time
        const u = new SpeechSynthesisUtterance(text);
        u.lang = 'zh-CN';
        u.rate = 1.05;
        if (voiceRef.current) u.voice = voiceRef.current;
        u.onend = () => {
          if (utteranceRef.current === u) {
            utteranceRef.current = null;
            setSpeaking(false);
          }
        };
        u.onerror = u.onend;
        utteranceRef.current = u;
        setSpeaking(true);
        synth.speak(u);
      } catch {
        // silent degrade: no crash when the engine misbehaves (AC-13)
        utteranceRef.current = null;
        setSpeaking(false);
      }
    },
    [supported],
  );

  const toggle = useCallback(() => {
    setEnabled((prev) => !prev);
  }, []);

  // Persist the toggle + silence the current read when switched off.
  // (Side effects live here, not in the setState updater — StrictMode safe.)
  useEffect(() => {
    try {
      localStorage.setItem(TTS_STORAGE_KEY, enabled ? 'on' : 'off');
    } catch {
      // private mode etc. — toggle still works for this session
    }
    if (!enabled) stop();
  }, [enabled, stop]);

  // Unmount (leave the page) → stop reading (AC-13).
  useEffect(() => stop, [stop]);

  return { supported, enabled, toggle, speaking, speak, stop };
}
