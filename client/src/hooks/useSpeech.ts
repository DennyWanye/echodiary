/**
 * useSpeech (Task 8 / AC-2): Web Speech API wrapper.
 *
 * - Feature detection: window.webkitSpeechRecognition ?? window.SpeechRecognition
 * - lang zh-CN, continuous, interimResults; start/stop driven by the talk button
 * - Aggregates final transcripts; interim results streamed to onInterim
 * - Empty-transcript guard: empty/whitespace-only final (incl. no-speech
 *   error) → onEmpty, no request is sent (caller returns to idle with hint)
 * - Unsupported browser or fatal recognition error → onUnavailable
 *   (caller shows TextInputFallback + toast)
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

/* Minimal local typings — SpeechRecognition is not in lib.dom. */
interface SpeechRecognitionAlternativeLike {
  transcript: string;
}
interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}
interface SpeechRecognitionResultListLike {
  length: number;
  [index: number]: SpeechRecognitionResultLike;
}
interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: SpeechRecognitionResultListLike;
}
interface SpeechRecognitionErrorEventLike {
  error: string;
}
interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getRecognitionCtor(): SpeechRecognitionCtor | undefined {
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.webkitSpeechRecognition ?? w.SpeechRecognition;
}

export interface UseSpeechCallbacks {
  /** Live transcript (aggregated finals + current interim) while listening. */
  onInterim: (text: string) => void;
  /** Non-empty trimmed final transcript, delivered once after stop/end. */
  onResult: (finalText: string) => void;
  /** Empty transcript guard: nothing usable was heard — do NOT send a request. */
  onEmpty: () => void;
  /** Unsupported / fatal error — switch to TextInputFallback. */
  onUnavailable: (reason: string) => void;
}

export interface UseSpeechApi {
  supported: boolean;
  listening: boolean;
  start: () => void;
  stop: () => void;
}

export function useSpeech(callbacks: UseSpeechCallbacks): UseSpeechApi {
  const cbRef = useRef(callbacks);
  useEffect(() => {
    cbRef.current = callbacks;
  });

  const supported = useMemo(() => getRecognitionCtor() !== undefined, []);
  const [listening, setListening] = useState(false);
  const recRef = useRef<SpeechRecognitionLike | null>(null);
  const finalRef = useRef('');
  /** Set when a fatal error already routed to onUnavailable (or on unmount). */
  const suppressEndRef = useRef(false);

  const start = useCallback(() => {
    const Ctor = getRecognitionCtor();
    if (!Ctor) {
      cbRef.current.onUnavailable('当前浏览器不支持语音识别');
      return;
    }
    if (recRef.current) return; // already listening

    finalRef.current = '';
    suppressEndRef.current = false;

    const rec = new Ctor();
    rec.lang = 'zh-CN';
    rec.continuous = true;
    rec.interimResults = true;

    rec.onresult = (event) => {
      let finals = '';
      let interim = '';
      for (let i = 0; i < event.results.length; i++) {
        const result = event.results[i];
        const alt = result[0];
        if (!alt) continue;
        if (result.isFinal) finals += alt.transcript;
        else interim += alt.transcript;
      }
      finalRef.current = finals;
      cbRef.current.onInterim((finals + interim).trim());
    };

    rec.onerror = (event) => {
      // no-speech / aborted end with an empty final transcript and are
      // handled by the empty guard in onend; anything else is fatal.
      if (event.error === 'no-speech' || event.error === 'aborted') return;
      suppressEndRef.current = true;
      recRef.current = null;
      setListening(false);
      cbRef.current.onUnavailable(`语音识别失败（${event.error}）`);
    };

    rec.onend = () => {
      recRef.current = null;
      setListening(false);
      if (suppressEndRef.current) return;
      const text = finalRef.current.trim();
      if (text === '') cbRef.current.onEmpty();
      else cbRef.current.onResult(text);
    };

    recRef.current = rec;
    try {
      rec.start();
      setListening(true);
    } catch {
      recRef.current = null;
      cbRef.current.onUnavailable('语音识别启动失败');
    }
  }, []);

  const stop = useCallback(() => {
    // Delivery happens in onend so late-arriving final results are kept.
    recRef.current?.stop();
  }, []);

  // Unmount: abort silently without firing callbacks.
  useEffect(
    () => () => {
      suppressEndRef.current = true;
      recRef.current?.abort();
      recRef.current = null;
    },
    [],
  );

  return { supported, listening, start, stop };
}
