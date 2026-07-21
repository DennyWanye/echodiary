// PROTOTYPE — throwaway. 「纸页」e-ink slate variant: warm paper, serif, ink-dot status.
import { useState } from 'react';
import { STATE_WORD, type DeviceVariantProps } from './DeviceVariantProps';
import './variants.css';

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

export default function VariantEink(p: DeviceVariantProps) {
  const [text, setText] = useState(p.textPrefill ?? '');
  const now = new Date();
  const dateLabel = `${now.getMonth() + 1} 月 ${now.getDate()} 日 · 周${WEEKDAYS[now.getDay()]}`;

  let kicker = '今日引子';
  let body: string = p.dailyPrompt ?? '今天有什么想说的吗？';
  let hint: string | undefined = p.idleHint ?? '按住下面的圆环，说给纸页听';
  if (p.savedNotice) {
    kicker = '';
    body = '已存好，明天见。';
    hint = undefined;
  } else if (p.state === 'listening') {
    kicker = '在听你说';
    body = p.interimText || '……';
    hint = undefined;
  } else if (p.state === 'thinking') {
    kicker = '你说的是';
    body = p.ctx.draft ?? '';
    hint = '正在慢慢读……';
  } else if (p.state === 'responding') {
    kicker = '回声';
    body = p.streamText;
    hint = undefined;
  } else if (p.state === 'error') {
    kicker = '走神了';
    body = p.errorMessage ?? '刚才没接住，再试一次。';
    hint = undefined;
  } else if (p.ctx.sessionOpen && p.ctx.lastReply) {
    kicker = '回声';
    body = p.ctx.lastReply;
    hint = '按住继续说，或存好这一页';
  }

  return (
    <div className="pv-eink-root" data-state={p.state}>
      <div className="pv-eink-slate">
        <div className="pv-eink-head">
          <span>{dateLabel}</span>
          <span className="pv-eink-status">
            <span className="pv-eink-dot" />
            {STATE_WORD[p.state]}
          </span>
        </div>
        <div className="pv-eink-body">
          {kicker && <div className="pv-eink-kicker">{kicker}</div>}
          <p className="pv-eink-text">{body}</p>
          {hint && <div className="pv-eink-hint">{hint}</div>}
          {p.state === 'error' && (
            <div className="pv-eink-actions">
              <button className="pv-eink-btn" onClick={p.onRetry}>再试一次</button>
              <button className="pv-eink-btn" onClick={p.onGiveUp}>先放着</button>
            </div>
          )}
          {p.state === 'idle' && p.ctx.sessionOpen && !p.savedNotice && (
            <div className="pv-eink-actions">
              <button className="pv-eink-btn" onClick={p.onFinish}>存好这一页</button>
            </div>
          )}
        </div>
        <div className="pv-eink-foot">
          <button
            className="pv-eink-talk"
            disabled={p.busy}
            onPointerDown={p.onPressStart}
            onPointerUp={p.onPressEnd}
            onPointerLeave={p.onPressEnd}
          >
            说话
          </button>
        </div>
      </div>
      {p.showTextInput && (
        <div className="pv-eink-input">
          <textarea
            rows={2}
            placeholder="或者，写在这一页上……"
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
            落笔
          </button>
        </div>
      )}
    </div>
  );
}
