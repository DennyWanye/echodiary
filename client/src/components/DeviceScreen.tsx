import type { ReactNode } from 'react';
import type { DeviceCtx, DeviceState } from '../machine/deviceState';

/** Static fallback prompt — AC-7 must never leave the idle screen blank. */
export const FALLBACK_DAILY_PROMPT = '今天有什么想说的吗？';

export interface DeviceScreenProps {
  state: DeviceState;
  ctx: DeviceCtx;
  /** AI daily prompt; empty/undefined falls back to FALLBACK_DAILY_PROMPT. */
  dailyPrompt?: string;
  /** Live interim transcript while listening. */
  interimText?: string;
  /** Accumulated streamed reply while responding (typewriter). */
  streamText?: string;
  /** Friendly message for the error state. */
  errorMessage?: string;
  /** Transient hint on idle screens (e.g. "没听清，再试一次或用文字输入"). */
  idleHint?: string;
  /** When true, overrides everything with the "已存好，明天见" notice (3s, driven by Home). */
  savedNotice?: boolean;
  /** "存好了" on the idle+sessionOpen screen. */
  onFinish?: () => void;
  /** Retry / give-up on the error screen. */
  onRetry?: () => void;
  onGiveUp?: () => void;
}

/**
 * Device small screen (Task 7 / AC-1/2/3/7/11).
 * Rendering matrix = state x ctx, per plan Task 7:
 *   idle + !sessionOpen  → daily prompt (static fallback when fetch failed)
 *   idle + sessionOpen   → last AI reply + "继续说 / 存好了" guidance
 *   listening            → live interim transcript
 *   thinking             → echo of the submitted text + "…在听" badge (AC-2)
 *   responding           → typewriter reply
 *   error                → friendly message + retry / give-up
 */
export default function DeviceScreen(props: DeviceScreenProps) {
  return (
    <div className="device-screen" data-state={props.state}>
      {renderContent(props)}
    </div>
  );
}

function renderContent({
  state,
  ctx,
  dailyPrompt,
  interimText,
  streamText,
  errorMessage,
  idleHint,
  savedNotice,
  onFinish,
  onRetry,
  onGiveUp,
}: DeviceScreenProps): ReactNode {
  if (savedNotice) {
    return <p className="screen-primary">已存好，明天见。</p>;
  }

  switch (state) {
    case 'idle': {
      if (!ctx.sessionOpen) {
        return (
          <>
            <p className="screen-hint">今日引子</p>
            <p className="screen-primary">
              {dailyPrompt?.trim() ? dailyPrompt : FALLBACK_DAILY_PROMPT}
            </p>
            {idleHint && <p className="screen-guide">{idleHint}</p>}
          </>
        );
      }
      return (
        <>
          <p className="screen-primary">{ctx.lastReply ?? ''}</p>
          {idleHint && <p className="screen-guide">{idleHint}</p>}
          <div className="screen-guide">
            <span>按住按钮继续说</span>
            {onFinish && (
              <button type="button" className="screen-btn" onClick={onFinish}>
                存好了
              </button>
            )}
          </div>
        </>
      );
    }

    case 'listening':
      return (
        <>
          <p className="screen-hint">在听你说</p>
          <p className="screen-primary">
            {interimText?.trim() ? interimText : '……'}
          </p>
        </>
      );

    case 'thinking':
      return (
        <>
          <p className="screen-primary">{ctx.draft ?? ''}</p>
          <p className="screen-hint">…在听</p>
        </>
      );

    case 'responding':
      return (
        <p className="screen-primary">
          {streamText ?? ''}
          <span className="screen-caret" />
        </p>
      );

    case 'error':
      return (
        <>
          <p className="screen-primary">
            {errorMessage ?? '好像出了点问题，可以再试一次。'}
          </p>
          <div className="screen-guide">
            {onRetry && (
              <button type="button" className="screen-btn" onClick={onRetry}>
                重试
              </button>
            )}
            {onGiveUp && (
              <button
                type="button"
                className="screen-btn screen-btn-danger"
                onClick={onGiveUp}
              >
                放弃
              </button>
            )}
          </div>
        </>
      );
  }
}
