/**
 * TapeDevice「答录机」— production theme (AC-12), promoted from the prototype
 * tape variant. Retro answering machine: reels, VU meter, phosphor LCD,
 * REC key as the talk button.
 *
 * v2 (AC-13): while TTS reads the reply aloud, the reels keep spinning and
 * the LED shows PLAY ▶ (green), driven by data-speaking + the LED word swap.
 */
import type { ReactNode } from 'react';
import TextInputFallback from '../TextInputFallback';
import type { DeviceThemeProps } from './DeviceThemeProps';
import type { DeviceState } from '../../machine/deviceState';
import './themes.css';

const LED_WORD: Record<DeviceState, string> = {
  idle: 'READY',
  listening: '● REC',
  thinking: 'PROC…',
  responding: 'PLAY ▶',
  error: 'ERR!',
};

export default function TapeDevice(p: DeviceThemeProps) {
  let lcd: ReactNode;
  if (p.savedNotice) {
    lcd = '磁带已归档，明天见。';
  } else if (p.state === 'listening') {
    lcd = p.interimText || '正在录音……';
  } else if (p.state === 'thinking') {
    lcd = (
      <>
        <span className="dim">{'> '}你留言说：{'\n'}</span>
        {p.ctx.draft}
      </>
    );
  } else if (p.state === 'responding') {
    lcd = p.streamText;
  } else if (p.state === 'error') {
    lcd = p.errorMessage ?? '磁带卡住了，按重试再来一次。';
  } else if (p.ctx.sessionOpen && p.ctx.lastReply) {
    lcd = p.ctx.lastReply;
  } else {
    lcd = (
      <>
        <span className="dim">{'> '}今日引子{'\n'}</span>
        {p.dailyPrompt ?? '今天有什么想说的吗？'}
      </>
    );
  }

  return (
    <div
      className="th-tape-root"
      data-state={p.state}
      data-speaking={p.speaking || undefined}
    >
      <div className="th-tape-deck">
        <div className="th-tape-brand">
          <span>ECHO·DECK 88</span>
          <span className="th-tape-led">
            {p.speaking ? 'PLAY ▶' : LED_WORD[p.state]}
          </span>
        </div>
        <div className="th-tape-window">
          <div className="th-tape-reel" />
          <div className="th-tape-vu">
            <div className="th-tape-needle" />
          </div>
          <div className="th-tape-reel" />
        </div>
        <div className="th-tape-lcd">{lcd}</div>
        <div className="th-tape-controls">
          <button
            type="button"
            className="th-tape-rec"
            disabled={p.busy}
            onPointerDown={p.onPressStart}
            onPointerUp={p.onPressEnd}
            onPointerLeave={p.onPressEnd}
          >
            按住留言
          </button>
          {p.state === 'error' ? (
            <>
              <button type="button" className="th-tape-key" onClick={p.onRetry}>
                重试
              </button>
              <button type="button" className="th-tape-key" onClick={p.onGiveUp}>
                弹出
              </button>
            </>
          ) : (
            p.ctx.sessionOpen &&
            !p.savedNotice &&
            p.state === 'idle' && (
              <button type="button" className="th-tape-key" onClick={p.onFinish}>
                归档 ■
              </button>
            )
          )}
          <span className="th-tape-hint">{p.idleHint ?? '给今天留一段言'}</span>
        </div>
      </div>
      {p.showTextInput && (
        <div className="th-tape-input">
          <TextInputFallback
            onSubmit={p.onSubmitText}
            disabled={p.busy}
            initialValue={p.textPrefill}
            placeholder="打字留言……"
          />
        </div>
      )}
    </div>
  );
}
