// PROTOTYPE — throwaway. 「光球」screenless ambient orb variant: the orb IS the button.
import { useState } from 'react';
import { STATE_WORD, type DeviceVariantProps } from './DeviceVariantProps';
import './variants.css';

export default function VariantOrb(p: DeviceVariantProps) {
  const [text, setText] = useState(p.textPrefill ?? '');

  let content: React.ReactNode;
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

  return (
    <div className="pv-orb-root" data-state={p.state}>
      <div className="pv-orb-stage">
        <span className="pv-orb-ripple" />
        <span className="pv-orb-ripple2" />
        <button
          className="pv-orb"
          aria-label="按住说话"
          disabled={p.busy}
          onPointerDown={p.onPressStart}
          onPointerUp={p.onPressEnd}
          onPointerLeave={p.onPressEnd}
        />
      </div>
      <div className="pv-orb-word">
        {STATE_WORD[p.state]}{p.state === 'idle' && !p.busy ? ' · 按住光球说话' : ''}
      </div>
      <div className="pv-orb-text">{content}</div>
      {(p.state === 'error' || (p.state === 'idle' && p.ctx.sessionOpen && !p.savedNotice)) && (
        <div className="pv-orb-actions">
          {p.state === 'error' ? (
            <>
              <button className="pv-orb-btn" onClick={p.onRetry}>重试</button>
              <button className="pv-orb-btn" onClick={p.onGiveUp}>先放下</button>
            </>
          ) : (
            <button className="pv-orb-btn" onClick={p.onFinish}>存好了</button>
          )}
        </div>
      )}
      {p.showTextInput && (
        <div className="pv-orb-input">
          <textarea
            rows={2}
            placeholder="也可以打字说给光听……"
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
            送出
          </button>
        </div>
      )}
    </div>
  );
}
