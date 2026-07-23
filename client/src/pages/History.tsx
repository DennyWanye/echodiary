/**
 * History (AC-6/8/9): date-desc diary list with summaries, empty-state
 * guidance, inline detail (full user/assistant conversation), "进行中" badge
 * for still-open diaries (card generation disabled for them), and the
 * CardPreviewModal entry point.
 *
 * v2:
 * - AC-14: "本周回声" header button → WeeklyEchoModal (letter view).
 * - AC-15: each list item shows a 3px mood color bar + a small mood label
 *   chip (hidden while the diary has no mood classification yet).
 */

import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getDiary, listDiaries } from '../api/client';
import type { DiaryDetail, DiarySummary } from '../api/client';
import { moodHex } from '../mood';
import CardPreviewModal from './CardPreviewModal';
import WeeklyEchoModal from './WeeklyEchoModal';
import './pages.css';

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('zh-CN', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function History() {
  const [diaries, setDiaries] = useState<DiarySummary[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<DiaryDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  /** Diary id whose CardPreviewModal is open; null = closed. */
  const [cardDiaryId, setCardDiaryId] = useState<string | null>(null);
  /** AC-14: 本周回声 letter modal. */
  const [weeklyOpen, setWeeklyOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    listDiaries()
      .then((list) => {
        if (!cancelled) setDiaries(list);
      })
      .catch(() => {
        if (!cancelled) setListError('日记列表暂时打不开，稍后再来看看吧。');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Load the detail whenever a diary is selected.
  useEffect(() => {
    if (selectedId === null) {
      setDetail(null);
      setDetailError(null);
      return;
    }
    let cancelled = false;
    setDetail(null);
    setDetailError(null);
    setDetailLoading(true);
    getDiary(selectedId)
      .then((d) => {
        if (!cancelled) setDetail(d);
      })
      .catch(() => {
        if (!cancelled) setDetailError('这篇日记暂时打不开，稍后再试试。');
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  const toggleSelect = (id: string) => {
    setSelectedId((cur) => (cur === id ? null : id));
  };

  return (
    <main className="page-history">
      <header className="page-history-header">
        <h1>日记回顾</h1>
        <div className="page-history-header-actions">
          <button
            type="button"
            className="weekly-echo-btn"
            onClick={() => setWeeklyOpen(true)}
          >
            <svg
              className="weekly-echo-icon"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="3" y="5" width="18" height="14" rx="2" />
              <path d="m3.5 7 8.5 6 8.5-6" />
            </svg>
            本周回声
          </button>
          <Link to="/">回到设备</Link>
        </div>
      </header>

      {listError && <p className="page-note">{listError}</p>}

      {!listError && diaries === null && (
        <p className="page-note">正在翻开日记本……</p>
      )}

      {diaries !== null && diaries.length === 0 && (
        <div className="history-empty">
          <p>还没有日记，去跟它说说今天吧。</p>
          <Link to="/">去说说话</Link>
        </div>
      )}

      {diaries !== null && diaries.length > 0 && (
        <ul className="history-list">
          {diaries.map((diary) => {
            const selected = selectedId === diary.id;
            // AC-15: mood color bar + label chip (absent until classified).
            const mood = moodHex(diary.moodColor);
            return (
              <li
                key={diary.id}
                className="history-item"
                data-selected={selected}
              >
                {mood && (
                  <span
                    className="history-mood-bar"
                    style={{ background: mood }}
                    aria-hidden="true"
                  />
                )}
                <button
                  type="button"
                  className="history-item-head"
                  onClick={() => toggleSelect(diary.id)}
                >
                  <span className="history-item-meta">
                    <span>{formatDate(diary.createdAt)}</span>
                    {diary.status === 'open' && (
                      <span className="history-badge">进行中</span>
                    )}
                    {mood && diary.moodLabel && (
                      <span
                        className="history-mood-chip"
                        style={{ borderColor: mood, color: mood }}
                      >
                        {diary.moodLabel}
                      </span>
                    )}
                  </span>
                  <span className="history-item-summary">
                    {diary.summary || '（这一天还没说什么）'}
                  </span>
                </button>

                {selected && (
                  <div className="history-detail">
                    {detailLoading && (
                      <p className="page-note">正在展开这一天……</p>
                    )}
                    {detailError && <p className="page-note">{detailError}</p>}
                    {detail && detail.id === diary.id && (
                      <>
                        <div className="chat-log">
                          {detail.messages.map((msg) => (
                            <div
                              key={msg.id}
                              className="chat-msg"
                              data-role={msg.role}
                            >
                              {msg.content}
                              <span className="chat-msg-time">
                                {formatDate(msg.createdAt)}
                              </span>
                            </div>
                          ))}
                        </div>
                        <div className="history-detail-actions">
                          {detail.status === 'open' ? (
                            <span className="history-detail-hint">
                              这篇日记还在进行中，收尾后才能生成匿名卡片
                            </span>
                          ) : (
                            <button
                              type="button"
                              className="primary-btn"
                              onClick={() => setCardDiaryId(diary.id)}
                            >
                              生成匿名卡片
                            </button>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {cardDiaryId !== null && (
        <CardPreviewModal
          diaryId={cardDiaryId}
          onClose={() => setCardDiaryId(null)}
        />
      )}

      {weeklyOpen && <WeeklyEchoModal onClose={() => setWeeklyOpen(false)} />}
    </main>
  );
}
