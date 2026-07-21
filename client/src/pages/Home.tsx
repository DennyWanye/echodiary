/**
 * Home — device core loop (AC-2/3/4/5/7/11) + v2 (AC-12/13/15/16) + v3 (AC-17/18).
 *
 * - Mount: fetch /api/daily-prompt for the idle screen (static fallback on
 *   failure, AC-7) and /api/mood-today for the orb idle tint (AC-15).
 * - Submit (voice final or text): lazy POST /api/diaries, then thinking →
 *   streamMessage → first token flips to responding (typewriter) → done back
 *   to idle with the reply kept on screen ("继续说 / 存好了", AC-3/4).
 * - "存好了": finishDiary → "已存好，明天见" 3s → fresh idle session (AC-5).
 * - Idle auto-finish: sessionOpen && (idle|error) for 3 minutes → finish.
 * - Error split (AC-11): connect phase (message NOT stored) → retry re-sends
 *   the draft; stream phase (stored) → POST /retry. connect+404 → silently
 *   rebuild the lazily-deleted session. Give-up on connect failure hands the
 *   draft to the text input — zero content loss.
 * - S-5 guard: empty/whitespace input never sends a request.
 *
 * v2:
 * - AC-12 dual themes: OrbDevice / TapeDevice, persisted under
 *   localStorage `echodiary-theme`; "换个表盘" toggles.
 * - AC-13 TTS: STREAM_DONE → speak the full reply (if the persisted sound
 *   switch is on); new submit / finish / unmount → stop. `speaking` drives
 *   the theme's talking motion.
 * - AC-15: today's mood color tints the orb while idle (refetched after a
 *   session is saved, since classification runs async server-side).
 * - AC-16 personas: 老友/损友/树洞, persisted under localStorage
 *   `echodiary-persona`, forwarded on every send/retry.
 *
 * v3:
 * - The nav no longer carries persona pills or the sound switch: both moved
 *   into SettingsPanel (AC-17 声线 + AC-18 自定义人格), reached via 设置.
 * - AC-18: `custom` persona sends `personaDescription` (localStorage
 *   `echodiary-persona-desc`). A 400 `invalid_persona_description` degrades
 *   to 老友 with a friendly note instead of dead-ending the device.
 * - AC-19/20: a 塔罗画像 nav entry links to /tarot.
 */

import { useEffect, useReducer, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  createDiary,
  finishDiary,
  getDailyPrompt,
  getMoodToday,
  INVALID_PERSONA_DESCRIPTION_HINT,
  isInvalidPersonaDescription,
  PERSONA_DESC_MAX,
  PERSONA_LABEL,
  streamMessage,
} from '../api/client';
import type { Persona, StreamFailure } from '../api/client';
import SettingsPanel from '../components/SettingsPanel';
import OrbDevice from '../components/themes/OrbDevice';
import TapeDevice from '../components/themes/TapeDevice';
import { THEME_LABEL } from '../components/themes/DeviceThemeProps';
import type { DeviceThemeProps, ThemeKey } from '../components/themes/DeviceThemeProps';
import { useSpeech } from '../hooks/useSpeech';
import { useTts } from '../hooks/useTts';
import { useTypewriter } from '../hooks/useTypewriter';
import { deviceReducer, initialMachine } from '../machine/deviceState';
import type { DeviceCtx, DeviceState } from '../machine/deviceState';
import { moodHex } from '../mood';
import './pages.css';

/** AC-5: auto-finish after 3 minutes of idle/error while a session is open. */
const IDLE_FINISH_MS = 3 * 60 * 1000;
/** "已存好，明天见" notice duration before resetting to a fresh session. */
const SAVED_NOTICE_MS = 3000;

const THEME_STORAGE_KEY = 'echodiary-theme';
const PERSONA_STORAGE_KEY = 'echodiary-persona';
const PERSONA_DESC_STORAGE_KEY = 'echodiary-persona-desc';

function readTheme(): ThemeKey {
  try {
    return localStorage.getItem(THEME_STORAGE_KEY) === 'tape' ? 'tape' : 'orb';
  } catch {
    return 'orb';
  }
}

function readPersonaDescription(): string {
  try {
    return (localStorage.getItem(PERSONA_DESC_STORAGE_KEY) ?? '').slice(
      0,
      PERSONA_DESC_MAX,
    );
  } catch {
    return '';
  }
}

function readPersona(): Persona {
  try {
    const v = localStorage.getItem(PERSONA_STORAGE_KEY);
    if (v === 'roast' || v === 'quiet') return v;
    // AC-18: 'custom' without a stored description is meaningless — a stale
    // pair like that must not silently send an empty persona.
    if (v === 'custom' && readPersonaDescription().trim() !== '') return 'custom';
    return 'friend';
  } catch {
    return 'friend';
  }
}

interface DebugPreset {
  label: string;
  state: DeviceState;
  ctx: DeviceCtx;
  interimText?: string;
  streamText?: string;
  errorMessage?: string;
  speaking?: boolean;
}

// Dev-only presets for eyeballing both themes' five states + speaking motion.
const DEBUG_PRESETS: DebugPreset[] = [
  { label: 'idle·新会话', state: 'idle', ctx: { sessionOpen: false } },
  {
    label: 'idle·会话中',
    state: 'idle',
    ctx: {
      sessionOpen: true,
      lastReply:
        '听起来今天真的很累，三个会连着开，外卖还送错了确实添堵。晚上有没有哪个瞬间让你稍微松了口气？',
    },
  },
  {
    label: 'listening',
    state: 'listening',
    ctx: { sessionOpen: true },
    interimText: '今天上了一天班，开了三个会……',
  },
  {
    label: 'thinking',
    state: 'thinking',
    ctx: {
      sessionOpen: true,
      draft: '今天上了一天班，开了三个会，中午外卖还送错了。',
    },
  },
  {
    label: 'responding',
    state: 'responding',
    ctx: { sessionOpen: true },
    streamText: '听起来今天真的很累，三个会连着开',
  },
  {
    label: 'speaking·TTS',
    state: 'idle',
    ctx: {
      sessionOpen: true,
      lastReply: '听起来今天真的很累，三个会连着开，外卖还送错了确实添堵。',
    },
    speaking: true,
  },
  {
    label: 'error',
    state: 'error',
    ctx: { sessionOpen: true, draft: '今天上了一天班。' },
    errorMessage: 'AI 暂时没有回应，可以重试一下。',
  },
];

export default function Home() {
  const [machine, dispatch] = useReducer(deviceReducer, initialMachine);
  const [dailyPrompt, setDailyPrompt] = useState<string | undefined>(undefined);
  const [interimText, setInterimText] = useState('');
  const [streamText, setStreamText] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | undefined>(undefined);
  const [idleHint, setIdleHint] = useState<string | undefined>(undefined);
  const [savedNotice, setSavedNotice] = useState(false);
  /** Text fallback forced visible (speech unavailable / connect give-up / user toggle). */
  const [textInputVisible, setTextInputVisible] = useState(false);
  /** Prefill handed to the text input after a connect-phase give-up. */
  const [textPrefill, setTextPrefill] = useState<string | undefined>(undefined);
  /** Bumped on any user interaction — resets the 3-minute idle timer. */
  const [activityTick, setActivityTick] = useState(0);
  const [debugIndex, setDebugIndex] = useState<number | null>(null);
  /** AC-12: persisted theme choice. */
  const [theme, setTheme] = useState<ThemeKey>(readTheme);
  /** AC-16/18: persisted listening persona + its free-form description. */
  const [persona, setPersona] = useState<Persona>(readPersona);
  const [personaDescription, setPersonaDescription] = useState<string>(
    readPersonaDescription,
  );
  /** AC-17/18: settings drawer visibility. */
  const [settingsOpen, setSettingsOpen] = useState(false);
  /** AC-15: today's mood color (hex) for the orb idle tint. */
  const [moodTint, setMoodTint] = useState<string | undefined>(undefined);

  /** AC-13/17: device voice. */
  const tts = useTts();
  /** Task 12: paced reveal so burst-delivered replies still type out. */
  const typewriter = useTypewriter(streamText);

  /** Lazy-created diary session id; null = no session yet (or just finished). */
  const diaryIdRef = useRef<string | null>(null);
  /** Mirror of the submitted text for retry routing (ctx.draft drives the screen). */
  const draftRef = useRef<string | undefined>(undefined);
  /** Current persona for send/retry bodies without re-binding the pipeline. */
  const personaRef = useRef<Persona>(persona);
  personaRef.current = persona;
  const personaDescRef = useRef<string>(personaDescription);
  personaDescRef.current = personaDescription;
  const lastErrorRef = useRef<StreamFailure | null>(null);
  const stateRef = useRef(machine.state);
  stateRef.current = machine.state;
  const abortRef = useRef<AbortController | null>(null);
  const unmountedRef = useRef(false);
  /** Set at stream end; the typewriter effect fires STREAM_DONE once caught up. */
  const pendingDoneRef = useRef(false);
  const timersRef = useRef<number[]>([]);

  useEffect(() => {
    // Reset on every mount: StrictMode dev runs mount→cleanup→mount, and a
    // stale `true` here silently kills the whole send pipeline.
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      abortRef.current?.abort();
      for (const id of timersRef.current) window.clearTimeout(id);
    };
  }, []);

  // AC-7: daily prompt on the idle screen; fetch failure keeps `undefined`
  // and the theme falls back to the static prompt (never a blank screen).
  useEffect(() => {
    let cancelled = false;
    getDailyPrompt()
      .then((p) => {
        if (!cancelled) setDailyPrompt(p);
      })
      .catch(() => {
        /* static fallback inside the theme */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // AC-15: today's mood tint (404 = no mood yet → keep default warm white).
  const fetchMoodTint = () => {
    getMoodToday()
      .then((m) => {
        if (!unmountedRef.current) setMoodTint(moodHex(m.color));
      })
      .catch(() => {
        /* no mood today (404) or transient failure — default tint */
      });
  };
  useEffect(fetchMoodTint, []);

  /* ------------------------- theme / persona / tts ------------------------ */

  const switchTheme = () => {
    setTheme((prev) => {
      const next: ThemeKey = prev === 'orb' ? 'tape' : 'orb';
      try {
        localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        /* private mode — keep in-memory choice */
      }
      return next;
    });
  };

  /** AC-16/18: commit a persona choice (+ description) and persist both. */
  const choosePersona = (p: Persona, description: string) => {
    const desc = description.trim().slice(0, PERSONA_DESC_MAX);
    // Guard: 'custom' is only meaningful with a description (AC-18).
    const next: Persona = p === 'custom' && desc === '' ? 'friend' : p;
    setPersona(next);
    setPersonaDescription(desc);
    personaRef.current = next;
    personaDescRef.current = desc;
    try {
      localStorage.setItem(PERSONA_STORAGE_KEY, next);
      localStorage.setItem(PERSONA_DESC_STORAGE_KEY, desc);
    } catch {
      /* private mode — keep in-memory choice */
    }
  };
  const choosePersonaRef = useRef(choosePersona);
  choosePersonaRef.current = choosePersona;

  /* ----------------------------- send pipeline ---------------------------- */

  const failWith = (failure: StreamFailure) => {
    lastErrorRef.current = failure;
    setErrorMessage(failure.message);
    // A mid-stream failure must not leave a pending STREAM_DONE armed.
    pendingDoneRef.current = false;
    tts.stop();
    // stream phase ⇒ the user message IS stored server-side: the session is
    // materially open, so the idle/error auto-finish timer must cover it.
    if (failure.phase === 'stream') dispatch({ type: 'OPEN_SESSION' });
    dispatch({ type: 'FAIL' });
  };

  /**
   * Run one SSE round. `text` undefined + retry=true → POST /retry.
   * allowRebuild guards the 404 silent-rebuild path to a single attempt.
   */
  const startStream = (
    id: string,
    text: string | undefined,
    retry: boolean,
    allowRebuild: boolean,
  ) => {
    const ac = new AbortController();
    abortRef.current = ac;
    let gotFirstToken = false;

    void streamMessage(id, text, {
      retry,
      persona: personaRef.current, // AC-16
      personaDescription: personaDescRef.current, // AC-18
      signal: ac.signal,
      onToken: (delta) => {
        if (unmountedRef.current) return;
        if (!gotFirstToken) {
          gotFirstToken = true;
          dispatch({ type: 'FIRST_TOKEN' }); // thinking → responding
        }
        setStreamText((prev) => prev + delta);
      },
      onDone: (full) => {
        if (unmountedRef.current) return;
        if (!gotFirstToken) {
          gotFirstToken = true;
          dispatch({ type: 'FIRST_TOKEN' });
        }
        setStreamText(full);
        lastErrorRef.current = null;
        draftRef.current = undefined;
        dispatch({ type: 'SET_LAST_REPLY', reply: full });
        dispatch({ type: 'OPEN_SESSION' });
        dispatch({ type: 'CLEAR_DRAFT' });
        // The typewriter is still catching up with the burst-delivered text:
        // stay in `responding` until it finishes (see the effect below), so the
        // device visibly "speaks" instead of dumping the reply at once.
        pendingDoneRef.current = true;
        tts.speak(full); // AC-13/17: voice starts now, text keeps typing alongside
      },
      onError: (failure) => {
        if (unmountedRef.current) return;
        // AC-18: the server refused this custom persona description — fall
        // back to 老友 so the device stays usable, and say so plainly. The
        // draft is untouched, so 重试 re-sends it with the preset persona.
        if (isInvalidPersonaDescription(failure, personaRef.current)) {
          choosePersonaRef.current('friend', personaDescRef.current);
          failWith({ ...failure, message: INVALID_PERSONA_DESCRIPTION_HINT });
          return;
        }
        // 404 on a /messages re-send: the 0-message session was lazily
        // finalized (deleted) server-side — silently rebuild and re-send.
        if (
          failure.phase === 'connect' &&
          failure.status === 404 &&
          allowRebuild &&
          !retry &&
          text !== undefined
        ) {
          diaryIdRef.current = null;
          void beginSend(text, false);
          return;
        }
        failWith(failure);
      },
    });
  };

  /** Ensure a diary session exists, then stream `text` as a new user message. */
  const beginSend = async (text: string, allowRebuild = true) => {
    let id = diaryIdRef.current;
    if (!id) {
      try {
        const created = await createDiary();
        id = created.id;
        diaryIdRef.current = id;
      } catch {
        if (!unmountedRef.current) {
          // createDiary failure = connect class: nothing reached the server.
          failWith({ phase: 'connect', message: '连不上服务，请检查后重试' });
        }
        return;
      }
      if (unmountedRef.current) return;
    }
    startStream(id, text, false, allowRebuild);
  };

  /** Shared submit pipeline for voice finals and typed text (AC-2). */
  const submitText = (raw: string) => {
    const text = raw.trim();
    if (text === '') return; // S-5 guard: never send an empty request
    const s = stateRef.current;
    if (s === 'thinking' || s === 'responding' || s === 'error') return;
    tts.stop(); // AC-13: a new submission silences the previous reply
    setIdleHint(undefined);
    setErrorMessage(undefined);
    setStreamText('');
    setTextPrefill(undefined);
    draftRef.current = text;
    dispatch({ type: 'SET_DRAFT', draft: text });
    dispatch({ type: 'SUBMIT' }); // idle|listening → thinking
    void beginSend(text);
  };

  /* ------------------------------- speech --------------------------------- */

  const speech = useSpeech({
    onInterim: setInterimText,
    onResult: submitText,
    onEmpty: () => {
      dispatch({ type: 'CANCEL_LISTEN' });
      setIdleHint('没听清，再试一次或用文字输入');
    },
    onUnavailable: () => {
      if (stateRef.current === 'listening') dispatch({ type: 'CANCEL_LISTEN' });
      setTextInputVisible(true);
      setIdleHint('语音不可用，用下面的文字输入吧');
    },
  });

  /* --------------------------- error state actions ------------------------ */

  const handleRetry = () => {
    const err = lastErrorRef.current;
    const id = diaryIdRef.current;
    const draft = draftRef.current;
    setErrorMessage(undefined);
    setStreamText('');
    dispatch({ type: 'RETRY' }); // error → thinking
    if (err?.phase === 'stream' && id) {
      // user message already stored → regenerate, never re-append (AC-11)
      startStream(id, undefined, true, false);
    } else if (draft) {
      // connect class → the message never landed: re-send POST /messages
      void beginSend(draft);
    } else if (id) {
      // degenerate fallback (e.g. connect failure of a /retry round)
      startStream(id, undefined, true, false);
    } else {
      dispatch({ type: 'GIVE_UP' });
    }
  };

  const handleGiveUp = () => {
    const err = lastErrorRef.current;
    lastErrorRef.current = null;
    setErrorMessage(undefined);
    dispatch({ type: 'GIVE_UP' }); // error → idle
    if (err?.phase === 'connect' && draftRef.current) {
      // content never reached the server — hand it to the text input (AC-11
      // zero-loss): force-show the fallback prefilled with the draft.
      setTextInputVisible(true);
      setTextPrefill(draftRef.current);
      setIdleHint('刚才没发出去，内容已放进下方输入框');
    }
    draftRef.current = undefined;
    dispatch({ type: 'CLEAR_DRAFT' });
  };

  /* ------------------------------ finish flow ------------------------------ */

  /** "存好了" button and the 3-minute idle auto-finish both land here (AC-5). */
  const finalizeSession = () => {
    const id = diaryIdRef.current;
    diaryIdRef.current = null;
    draftRef.current = undefined;
    lastErrorRef.current = null;
    tts.stop(); // AC-13: saving off ends the read-aloud
    setErrorMessage(undefined);
    setIdleHint(undefined);
    setTextPrefill(undefined);
    if (id) {
      finishDiary(id).catch(() => {
        // best effort — the server's lazy finalize is the backup
      });
    }
    if (stateRef.current === 'error') dispatch({ type: 'GIVE_UP' });
    setSavedNotice(true);
    const t = window.setTimeout(() => {
      setSavedNotice(false);
      dispatch({ type: 'CLOSE_SESSION' }); // ctx reset → idle shows daily prompt
      // AC-15: mood classification runs async after finish — refresh the tint
      // (may still miss a slow classification; next visit picks it up).
      fetchMoodTint();
    }, SAVED_NOTICE_MS);
    timersRef.current.push(t);
  };

  const finalizeRef = useRef(finalizeSession);
  finalizeRef.current = finalizeSession;

  // Task 12: leave `responding` only after the paced typewriter has shown every
  // arrived character, so the reply visibly types out even though the relay
  // delivers it in one burst.
  useEffect(() => {
    if (!pendingDoneRef.current || !typewriter.caughtUp) return;
    pendingDoneRef.current = false;
    dispatch({ type: 'STREAM_DONE' }); // responding → idle (reply kept on screen)
  }, [typewriter.caughtUp]);

  // AC-5 idle timer: only runs while a session is open AND the device sits in
  // idle or error; any interaction (activityTick) or state change resets it.
  const machineState = machine.state;
  const sessionOpen = machine.ctx.sessionOpen;
  useEffect(() => {
    if (!sessionOpen || savedNotice) return;
    if (machineState !== 'idle' && machineState !== 'error') return;
    const t = window.setTimeout(() => finalizeRef.current(), IDLE_FINISH_MS);
    return () => window.clearTimeout(t);
  }, [machineState, sessionOpen, savedNotice, activityTick]);

  /* -------------------------------- render -------------------------------- */

  const preset = debugIndex !== null ? DEBUG_PRESETS[debugIndex] : undefined;
  const state = preset?.state ?? machine.state;
  const ctx = preset?.ctx ?? machine.ctx;
  const busy = state === 'thinking' || state === 'responding';
  const showTextInput = textInputVisible || !speech.supported;

  const handlePressStart = () => {
    if (busy || stateRef.current === 'error') return;
    if (!speech.supported) {
      setTextInputVisible(true);
      setIdleHint('语音不可用，用下面的文字输入吧');
      return;
    }
    tts.stop(); // AC-13: talking over the device stops its voice
    setIdleHint(undefined);
    setInterimText('');
    dispatch({ type: 'PRESS_TALK' });
    speech.start();
  };

  const handlePressEnd = () => {
    speech.stop(); // delivery (onResult / onEmpty) drives the next transition
  };

  const bumpActivity = () => setActivityTick((t) => t + 1);

  const themeProps: DeviceThemeProps = {
    state,
    ctx,
    dailyPrompt,
    interimText: preset?.interimText ?? interimText,
    streamText: preset?.streamText ?? typewriter.revealed,
    errorMessage: preset?.errorMessage ?? errorMessage,
    idleHint,
    savedNotice,
    showTextInput,
    textPrefill,
    busy,
    speaking: preset?.speaking ?? tts.speaking, // AC-13
    moodTint, // AC-15 (orb only)
    onPressStart: handlePressStart,
    onPressEnd: handlePressEnd,
    onSubmitText: submitText,
    onFinish: finalizeSession,
    onRetry: handleRetry,
    onGiveUp: handleGiveUp,
  };

  return (
    <main
      className="page-home"
      onPointerDown={bumpActivity}
      onKeyDown={bumpActivity}
    >
      {theme === 'tape' ? (
        <TapeDevice {...themeProps} />
      ) : (
        <OrbDevice {...themeProps} />
      )}
      <nav className="page-nav">
        <Link to="/history">日记回顾</Link>
        <Link to="/tarot">塔罗画像</Link>
        <button type="button" className="link-btn" onClick={switchTheme}>
          换个表盘 · {THEME_LABEL[theme === 'orb' ? 'tape' : 'orb']}
        </button>
        {/* AC-17/18: voice + persona settings live in the drawer now. */}
        <button
          type="button"
          className="link-btn"
          aria-haspopup="dialog"
          aria-expanded={settingsOpen}
          onClick={() => setSettingsOpen(true)}
        >
          设置 · {PERSONA_LABEL[persona]}
        </button>
        {speech.supported && (
          <button
            type="button"
            className="link-btn"
            onClick={() => {
              setTextInputVisible((v) => !v);
              if (showTextInput) setTextPrefill(undefined);
            }}
          >
            {showTextInput ? '收起文字输入' : '改用文字输入'}
          </button>
        )}
      </nav>
      {settingsOpen && (
        <SettingsPanel
          persona={persona}
          personaDescription={personaDescription}
          onPersonaChange={choosePersona}
          onClose={() => setSettingsOpen(false)}
        />
      )}
      {import.meta.env.DEV && (
        <aside className="debug-panel">
          <span className="debug-title">表盘状态预览（dev-only）</span>
          <button
            type="button"
            data-active={debugIndex === null}
            onClick={() => setDebugIndex(null)}
          >
            live
          </button>
          {DEBUG_PRESETS.map((p, i) => (
            <button
              key={p.label}
              type="button"
              data-active={debugIndex === i}
              onClick={() => setDebugIndex(i)}
            >
              {p.label}
            </button>
          ))}
        </aside>
      )}
    </main>
  );
}
