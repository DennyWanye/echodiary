/**
 * OrbDevice「光球」— production theme (AC-12), promoted from the prototype
 * orb variant. Screenless ambient orb: the orb IS the talk button, text
 * floats beneath it.
 *
 * v2: data-speaking drives the AC-13 shimmer; moodTint (AC-15) tints the
 * idle orb with today's mood color (inline --orb wins over the class-level
 * default but is only applied when idle with no open session, so the five
 * state colors stay untouched).
 */
import type { CSSProperties, ReactNode } from 'react';
import TextInputFallback from '../TextInputFallback';
import { STATE_WORD, type DeviceThemeProps } from './DeviceThemeProps';
import './themes.css';

export default function OrbDevice(p: DeviceThemeProps) {
  let content: ReactNode;
  if (p.savedNotice) {
    content = '已存好，光会替你记得今天。';
  } else if (p.state === 'listening') {
    content = p.interimText || <span className="dim">光在听……</span>;
  } else if (p.state === 'thinking') {
    content = (
      <>
        {p.ctx.draft}
        {'\n'}
        <span className="dim">…在听</span>
      </>
    );
  } else if (p.state === 'responding') {
    content = p.streamText;
  } else if (p.state === 'error') {
    content = p.errorMessage ?? '光闪了一下，没接住。';
  } else if (p.ctx.sessionOpen && p.ctx.lastReply) {
    content = p.ctx.lastReply;
  } else {
    content = (
      <>
        <span className="dim">今日引子</span>
        {'\n'}
        {p.dailyPrompt ?? '今天有什么想说的吗？'}
      </>
    );
  }

  // AC-15: idle + no session → today's mood tints the orb; any interaction
  // state falls back to the state palette (inline style removed).
  const moodStyle: CSSProperties | undefined =
    p.state === 'idle' && !p.ctx.sessionOpen && !p.speaking && p.moodTint
      ? ({ '--orb': p.moodTint } as CSSProperties)
      : undefined;

  return (
    <div
      className="th-orb-root"
      data-state={p.state}
      data-speaking={p.speaking || undefined}
    >
      <div className="th-orb-stage">
        <span className="th-orb-ripple" />
        <span className="th-orb-ripple2" />
        <button
          type="button"
          className="th-orb"
          style={moodStyle}
          aria-label="按住说话"
          disabled={p.busy}
          onPointerDown={p.onPressStart}
          onPointerUp={p.onPressEnd}
          onPointerLeave={p.onPressEnd}
        />
      </div>
      <div className="th-orb-word">
        {p.speaking
          ? '在念'
          : STATE_WORD[p.state] +
            (p.state === 'idle' && !p.busy ? ' · 按住光球说话' : '')}
      </div>
      <div className="th-orb-text">{content}</div>
      {p.idleHint && p.state === 'idle' && !p.savedNotice && (
        <div className="th-orb-hint">{p.idleHint}</div>
      )}
      {(p.state === 'error' ||
        (p.state === 'idle' && p.ctx.sessionOpen && !p.savedNotice)) && (
        <div className="th-orb-actions">
          {p.state === 'error' ? (
            <>
              <button type="button" className="th-orb-btn" onClick={p.onRetry}>
                重试
              </button>
              <button type="button" className="th-orb-btn" onClick={p.onGiveUp}>
                先放下
              </button>
            </>
          ) : (
            <button type="button" className="th-orb-btn" onClick={p.onFinish}>
              存好了
            </button>
          )}
        </div>
      )}
      {p.showTextInput && (
        <div className="th-orb-input">
          <TextInputFallback
            onSubmit={p.onSubmitText}
            disabled={p.busy}
            initialValue={p.textPrefill}
            placeholder="也可以打字说给光听……"
          />
        </div>
      )}
    </div>
  );
}
