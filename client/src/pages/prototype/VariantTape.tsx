// PROTOTYPE — throwaway. 「答录机」retro tape recorder variant: reels, VU meter, phosphor LCD.
import { useState } from 'react';
import type { DeviceVariantProps } from './DeviceVariantProps';
import './variants.css';

const LED_WORD: Record<string, string> = {
  idle: 'READY',
  listening: '● REC',
  thinking: 'PROC…',
  responding: 'PLAY ▶',
  error: 'ERR!',
};

export default function VariantTape(p: DeviceVariantProps) {
  const [text, setText] = useState(p.textPrefill ?? '');

  let lcd: React.ReactNode;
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
    <div className="pv-tape-root" data-state={p.state}>
      <div className="pv-tape-deck">
        <div className="pv-tape-brand">
          <span>ECHO·DECK 88</span>
          <span className="pv-tape-led">{LED_WORD[p.state]}</span>
        </div>
        <div className="pv-tape-window">
          <div className="pv-tape-reel" />
          <div className="pv-tape-vu">
            <div className="pv-tape-needle" />
          </div>
          <div className="pv-tape-reel" />
        </div>
        <div className="pv-tape-lcd">{lcd}</div>
        <div className="pv-tape-controls">
          <button
            className="pv-tape-rec"
            disabled={p.busy}
            onPointerDown={p.onPressStart}
            onPointerUp={p.onPressEnd}
            onPointerLeave={p.onPressEnd}
          >
            按住留言
          </button>
          {p.state === 'error' ? (
            <>
              <button className="pv-tape-key" onClick={p.onRetry}>重试</button>
              <button className="pv-tape-key" onClick={p.onGiveUp}>弹出</button>
            </>
          ) : (
            p.ctx.sessionOpen && !p.savedNotice && p.state === 'idle' && (
              <button className="pv-tape-key" onClick={p.onFinish}>归档 ■</button>
            )
          )}
          <span className="pv-tape-hint">{p.idleHint ?? '给今天留一段言'}</span>
        </div>
      </div>
      {p.showTextInput && (
        <div className="pv-tape-input">
          <textarea
            rows={2}
            placeholder="打字留言……"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <button
            disabled={p.busy || text.trim() === ''}
            onClick={() => {
              p.onSubmitText(text);
              setText('');
            }}
          >
            送带
          </button>
        </div>
      )}
    </div>
  );
}
