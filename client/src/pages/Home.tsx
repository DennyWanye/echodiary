/**
 * Home — MINIMAL PLACEHOLDER (full core loop is Task 9, NOT this file).
 *
 * TODO(T9): replace the demo pieces below with the real loop:
 *   - fetch /api/daily-prompt on mount (idle screen)
 *   - lazy POST /api/diaries before first submit
 *   - submit → thinking → api/client.streamMessage → responding → idle
 *   - "存好了" → finishDiary + saved notice; 3-minute idle auto-finish
 *   - connect/stream error classification → draft re-send vs /retry
 *
 * What IS real here (for T7/T8 eyeball verification):
 *   - the device assembly (DeviceShell/StatusLight/DeviceScreen/TalkButton)
 *   - the real deviceReducer state machine driving light + screen
 *   - useSpeech wired to the talk button (interim echo / empty guard / fallback)
 *   - a dev-only five-state debug preset panel (keep dev-only or remove in T9)
 *   - a dev-only canned reply stream so thinking→responding→idle is visible
 *     without the server (TODO(T9): delete once streamMessage is wired)
 */

import { useEffect, useReducer, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import DeviceScreen from '../components/DeviceScreen';
import DeviceShell from '../components/DeviceShell';
import StatusLight from '../components/StatusLight';
import TalkButton from '../components/TalkButton';
import TextInputFallback from '../components/TextInputFallback';
import { useSpeech } from '../hooks/useSpeech';
import { deviceReducer, initialMachine } from '../machine/deviceState';
import type { DeviceCtx, DeviceState } from '../machine/deviceState';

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
  const [interimText, setInterimText] = useState('');
  const [streamText, setStreamText] = useState('');
  const [idleHint, setIdleHint] = useState<string | undefined>(undefined);
  const [savedNotice, setSavedNotice] = useState(false);
  const [debugIndex, setDebugIndex] = useState<number | null>(null);
  const timersRef = useRef<number[]>([]);

  useEffect(
    () => () => {
      for (const id of timersRef.current) {
        window.clearTimeout(id);
        window.clearInterval(id);
      }
    },
    [],
  );

  // TODO(T9): delete — local canned reply so the five-state cycle is
  // visible without the server. Real impl calls api/client.streamMessage.
  const runDemoReply = (draft: string) => {
    if (!import.meta.env.DEV) return;
    const reply = `听到了，你说「${draft.slice(0, 12)}${
      draft.length > 12 ? '……' : ''
    }」。今天还有什么想多讲一点的吗？`;
    const timeout = window.setTimeout(() => {
      dispatch({ type: 'FIRST_TOKEN' });
      let shown = 0;
      const interval = window.setInterval(() => {
        shown += 1;
        setStreamText(reply.slice(0, shown));
        if (shown >= reply.length) {
          window.clearInterval(interval);
          dispatch({ type: 'SET_LAST_REPLY', reply });
          dispatch({ type: 'OPEN_SESSION' });
          dispatch({ type: 'STREAM_DONE' });
        }
      }, 45);
      timersRef.current.push(interval);
    }, 900);
    timersRef.current.push(timeout);
  };

  const submitText = (text: string) => {
    setIdleHint(undefined);
    setStreamText('');
    dispatch({ type: 'SET_DRAFT', draft: text });
    dispatch({ type: 'SUBMIT' });
    runDemoReply(text);
  };

  const speech = useSpeech({
    onInterim: setInterimText,
    onResult: submitText,
    onEmpty: () => {
      dispatch({ type: 'CANCEL_LISTEN' });
      setIdleHint('没听清，再试一次或用文字输入');
    },
    onUnavailable: () => {
      if (machine.state === 'listening') dispatch({ type: 'CANCEL_LISTEN' });
      setIdleHint('语音不可用，用下面的文字输入吧');
    },
  });

  const preset = debugIndex !== null ? DEBUG_PRESETS[debugIndex] : undefined;
  const state = preset?.state ?? machine.state;
  const ctx = preset?.ctx ?? machine.ctx;
  const busy = state === 'thinking' || state === 'responding';

  const handlePressStart = () => {
    if (busy) return;
    if (!speech.supported) {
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

  const handleFinish = () => {
    // TODO(T9): call finishDiary(diaryId) — placeholder only plays the screen flow.
    setSavedNotice(true);
    const timeout = window.setTimeout(() => {
      setSavedNotice(false);
      dispatch({ type: 'CLOSE_SESSION' });
    }, 3000);
    timersRef.current.push(timeout);
  };

  return (
    <main className="page-home">
      <DeviceShell
        statusLight={<StatusLight state={state} />}
        screen={
          <DeviceScreen
            state={state}
            ctx={ctx}
            dailyPrompt={undefined /* TODO(T9): getDailyPrompt() */}
            interimText={preset?.interimText ?? interimText}
            streamText={preset?.streamText ?? streamText}
            errorMessage={preset?.errorMessage}
            idleHint={idleHint}
            savedNotice={savedNotice}
            onFinish={handleFinish}
            onRetry={() => dispatch({ type: 'RETRY' })}
            onGiveUp={() => dispatch({ type: 'GIVE_UP' })}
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
          <TextInputFallback onSubmit={submitText} disabled={busy} />
        }
      />
      <nav className="page-nav">
        <Link to="/history">日记回顾</Link>
      </nav>
      {import.meta.env.DEV && (
        <aside className="debug-panel">
          <span className="debug-title">
            五态调试（dev-only，T9 联调后移除或保留）
          </span>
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
