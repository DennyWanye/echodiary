/**
 * Home — device core loop (Task 9 / AC-2/3/4/5/7/11).
 *
 * - Mount: fetch /api/daily-prompt for the idle screen (static fallback on failure, AC-7).
 * - Submit (voice final or text): lazy POST /api/diaries, then thinking →
 *   streamMessage → first token flips to responding (typewriter) → done back
 *   to idle with the reply kept on screen ("继续说 / 存好了", AC-3/4).
 * - "存好了": finishDiary → "已存好，明天见" 3s → fresh idle session (AC-5).
 * - Idle auto-finish: sessionOpen && (idle|error) for 3 minutes → finish;
 *   any interaction resets the timer (AC-5, second guard beside the server's
 *   lazy finalize).
 * - Error split (AC-11): connect phase (user message NOT stored) → retry
 *   re-sends the draft via POST /messages; stream phase (message stored) →
 *   retry via POST /retry. connect + 404 → the 0-message session was lazily
 *   deleted server-side: silently rebuild the diary and re-send the draft.
 *   Giving up a connect failure force-shows TextInputFallback prefilled with
 *   the draft — zero content loss either way.
 * - S-5 guard: empty/whitespace input never sends a request (voice side is
 *   covered by useSpeech onEmpty; text side re-guarded here).
 */

import { useEffect, useReducer, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
// PROTOTYPE imports — throwaway variant exploration, DEV-only (see prototype/NOTES.md)
import PrototypeSwitcher from './prototype/PrototypeSwitcher';
import VariantEink from './prototype/VariantEink';
import VariantTape from './prototype/VariantTape';
import VariantOrb from './prototype/VariantOrb';
import type { DeviceVariantProps } from './prototype/DeviceVariantProps';
import {
  createDiary,
  finishDiary,
  getDailyPrompt,
  streamMessage,
} from '../api/client';
import type { StreamFailure } from '../api/client';
import DeviceScreen from '../components/DeviceScreen';
import DeviceShell from '../components/DeviceShell';
import StatusLight from '../components/StatusLight';
import TalkButton from '../components/TalkButton';
import TextInputFallback from '../components/TextInputFallback';
import { useSpeech } from '../hooks/useSpeech';
import { deviceReducer, initialMachine } from '../machine/deviceState';
import type { DeviceCtx, DeviceState } from '../machine/deviceState';
import './pages.css';

/** AC-5: auto-finish after 3 minutes of idle/error while a session is open. */
const IDLE_FINISH_MS = 3 * 60 * 1000;
/** "已存好，明天见" notice duration before resetting to a fresh session. */
const SAVED_NOTICE_MS = 3000;

interface DebugPreset {
  label: string;
  state: DeviceState;
  ctx: DeviceCtx;
  interimText?: string;
  streamText?: string;
  errorMessage?: string;
}

// Dev-only five-state presets for eyeballing light effects + screen matrix.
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
  /** Prefill handed to TextInputFallback after a connect-phase give-up. */
  const [textPrefill, setTextPrefill] = useState<string | undefined>(undefined);
  /** Bumped on any user interaction — resets the 3-minute idle timer. */
  const [activityTick, setActivityTick] = useState(0);
  const [debugIndex, setDebugIndex] = useState<number | null>(null);
  // PROTOTYPE — ?variant= reader for the throwaway design variants.
  const [searchParams] = useSearchParams();

  /** Lazy-created diary session id; null = no session yet (or just finished). */
  const diaryIdRef = useRef<string | null>(null);
  /** Mirror of the submitted text for retry routing (ctx.draft drives the screen). */
  const draftRef = useRef<string | undefined>(undefined);
  const lastErrorRef = useRef<StreamFailure | null>(null);
  const stateRef = useRef(machine.state);
  stateRef.current = machine.state;
  const abortRef = useRef<AbortController | null>(null);
  const unmountedRef = useRef(false);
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
  // and DeviceScreen falls back to the static prompt (never a blank screen).
  useEffect(() => {
    let cancelled = false;
    getDailyPrompt()
      .then((p) => {
        if (!cancelled) setDailyPrompt(p);
      })
      .catch(() => {
        /* static fallback in DeviceScreen */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  /* ----------------------------- send pipeline ---------------------------- */

  const failWith = (failure: StreamFailure) => {
    lastErrorRef.current = failure;
    setErrorMessage(failure.message);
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
        dispatch({ type: 'STREAM_DONE' }); // responding → idle (reply kept on screen)
      },
      onError: (failure) => {
        if (unmountedRef.current) return;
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
    setErrorMessage(undefined);
    setIdleHint(undefined);
    setTextPrefill(undefined);
    if (id) {
      finishDiary(id).catch(() => {
        // best effort — the server's lazy finalize (plan Task 2) is the backup
      });
    }
    if (stateRef.current === 'error') dispatch({ type: 'GIVE_UP' });
    setSavedNotice(true);
    const t = window.setTimeout(() => {
      setSavedNotice(false);
      dispatch({ type: 'CLOSE_SESSION' }); // ctx reset → idle shows daily prompt
    }, SAVED_NOTICE_MS);
    timersRef.current.push(t);
  };

  const finalizeRef = useRef(finalizeSession);
  finalizeRef.current = finalizeSession;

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
    setIdleHint(undefined);
    setInterimText('');
    dispatch({ type: 'PRESS_TALK' });
    speech.start();
  };

  const handlePressEnd = () => {
    speech.stop(); // delivery (onResult / onEmpty) drives the next transition
  };

  const bumpActivity = () => setActivityTick((t) => t + 1);

  // PROTOTYPE — variant selection via ?variant=, DEV-only; production always 'classic'.
  const variantKey = import.meta.env.DEV ? (searchParams.get('variant') ?? 'classic') : 'classic';
  const variantProps: DeviceVariantProps = {
    state,
    ctx,
    dailyPrompt,
    interimText: preset?.interimText ?? interimText,
    streamText: preset?.streamText ?? streamText,
    errorMessage: preset?.errorMessage ?? errorMessage,
    idleHint,
    savedNotice,
    showTextInput,
    textPrefill,
    busy,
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
      {variantKey === 'eink' ? (
        <VariantEink {...variantProps} />
      ) : variantKey === 'tape' ? (
        <VariantTape {...variantProps} />
      ) : variantKey === 'orb' ? (
        <VariantOrb {...variantProps} />
      ) : (
      <DeviceShell
        state={state}
        statusLight={<StatusLight state={state} />}
        screen={
          <DeviceScreen
            state={state}
            ctx={ctx}
            dailyPrompt={dailyPrompt}
            interimText={preset?.interimText ?? interimText}
            streamText={preset?.streamText ?? streamText}
            errorMessage={preset?.errorMessage ?? errorMessage}
            idleHint={idleHint}
            savedNotice={savedNotice}
            onFinish={finalizeSession}
            onRetry={handleRetry}
            onGiveUp={handleGiveUp}
          />
        }
        talkButton={
          <TalkButton
            disabled={busy}
            onPressStart={handlePressStart}
            onPressEnd={handlePressEnd}
          />
        }
        footer={
          showTextInput ? (
            <TextInputFallback
              onSubmit={submitText}
              disabled={busy}
              initialValue={textPrefill}
            />
          ) : undefined
        }
      />
      )}
      {import.meta.env.DEV && (
        <PrototypeSwitcher
          current={variantKey}
          variants={[
            ['classic', '现行·拟物床头'],
            ['eink', '纸页·墨水屏'],
            ['tape', '答录机·磁带机'],
            ['orb', '光球·无屏氛围'],
          ]}
        />
      )}
      <nav className="page-nav">
        <Link to="/history">日记回顾</Link>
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
      {import.meta.env.DEV && (
        <aside className="debug-panel">
          <span className="debug-title">五态调试（dev-only）</span>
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
