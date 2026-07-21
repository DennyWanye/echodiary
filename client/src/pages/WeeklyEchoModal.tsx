/**
 * WeeklyEchoModal (AC-14) — "本周回声" letter, opened from the History header.
 *
 * Flow: open → GET /api/weekly-echo.
 *   200 → show the cached letter.
 *   404 → not generated this week → "为这一周写封信" button → POST.
 * POST 200 → letter; POST 409 → "这周还没有存下的日记" friendly empty state.
 * Letter view actions: 朗读/停止 (useTts, AC-13 联动) | 重新生成 | 关闭.
 * Closing or unmounting stops any read-aloud.
 *
 * Visual: warm letter paper + serif type (.weekly-letter, pages.css) —
 * deliberately breaking from the dark app chrome.
 */

import { useEffect, useState } from 'react';
import { ApiError, generateWeeklyEcho, getWeeklyEcho } from '../api/client';
import type { WeeklyEcho } from '../api/client';
import { useTts } from '../hooks/useTts';
import './pages.css';

type Phase =
  | 'checking' // GET in flight
  | 'fresh' // no letter this week yet (GET 404)
  | 'generating' // POST in flight
  | 'ready' // letter on screen
  | 'empty' // POST 409 — no finished diaries this week
  | 'error'; // transport / server failure

function formatWeekStart(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('zh-CN', { month: 'long', day: 'numeric' });
}

export interface WeeklyEchoModalProps {
  onClose: () => void;
}

export default function WeeklyEchoModal({ onClose }: WeeklyEchoModalProps) {
  const [phase, setPhase] = useState<Phase>('checking');
  const [letter, setLetter] = useState<WeeklyEcho | null>(null);
  const [errorText, setErrorText] = useState('');
  const tts = useTts();

  // Open → look for this week's cached letter.
  useEffect(() => {
    let cancelled = false;
    getWeeklyEcho()
      .then((l) => {
        if (cancelled) return;
        setLetter(l);
        setPhase('ready');
      })
      .catch((err) => {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 404) {
          setPhase('fresh'); // nothing this week yet — offer to write one
        } else {
          setErrorText('回声暂时听不清，稍后再试试。');
          setPhase('error');
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const generate = async () => {
    tts.stop();
    setPhase('generating');
    setErrorText('');
    try {
      const l = await generateWeeklyEcho();
      setLetter(l);
      setPhase('ready');
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setPhase('empty'); // AC-14: no finished diaries in the past 7 days
      } else {
        setErrorText(
          err instanceof Error && err.message
            ? err.message
            : '这封信没写成，请再试一次。',
        );
        setPhase('error');
      }
    }
  };

  const close = () => {
    tts.stop(); // AC-13: leaving the letter stops the read-aloud
    onClose();
  };

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true">
      <div className="modal weekly-modal">
        <h2 className="modal-title">本周回声</h2>

        {phase === 'checking' && (
          <p className="modal-status">正在找这一周的回声……</p>
        )}

        {phase === 'fresh' && (
          <>
            <p className="modal-status">
              这一周还没有写成信。要不要让它把这几天的日记，写成一封给你的信？
            </p>
            <div className="modal-actions">
              <button type="button" className="ghost-btn" onClick={close}>
                关闭
              </button>
              <button
                type="button"
                className="primary-btn"
                onClick={() => void generate()}
              >
                为这一周写封信
              </button>
            </div>
          </>
        )}

        {phase === 'generating' && (
          <p className="modal-status">正在把这一周慢慢读一遍，写信中……</p>
        )}

        {phase === 'empty' && (
          <>
            <p className="modal-status">
              这周还没有存下的日记。先去跟它说说话，下周再来听回声吧。
            </p>
            <div className="modal-actions">
              <button type="button" className="ghost-btn" onClick={close}>
                关闭
              </button>
            </div>
          </>
        )}

        {phase === 'error' && (
          <>
            <p className="modal-error">{errorText}</p>
            <div className="modal-actions">
              <button type="button" className="ghost-btn" onClick={close}>
                关闭
              </button>
              <button
                type="button"
                className="primary-btn"
                onClick={() => void generate()}
              >
                再试一次
              </button>
            </div>
          </>
        )}

        {phase === 'ready' && letter && (
          <>
            <div className="weekly-letter">
              <p className="weekly-letter-meta">
                {formatWeekStart(letter.weekStart)}那一周 ·{' '}
                {letter.diaryCount} 篇日记的回声
              </p>
              <p className="weekly-letter-body">{letter.content}</p>
              <p className="weekly-letter-sign">—— 一直在听的它</p>
            </div>
            <div className="modal-actions">
              <button type="button" className="ghost-btn" onClick={close}>
                关闭
              </button>
              <button
                type="button"
                className="ghost-btn"
                onClick={() => void generate()}
              >
                重新生成
              </button>
              {tts.supported && (
                <button
                  type="button"
                  className="primary-btn"
                  onClick={() =>
                    tts.speaking
                      ? tts.stop()
                      : tts.speak(letter.content, { force: true })
                  }
                >
                  {tts.speaking ? '停止朗读' : '朗读这封信'}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
