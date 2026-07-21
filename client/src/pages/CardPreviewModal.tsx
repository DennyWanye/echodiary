/**
 * CardPreviewModal (Task 10 / AC-8/9) — lives inside the History detail view,
 * not a standalone route (ARCHITECTURE §2).
 *
 * Flow: open → generateCard (loading) → preview (card visual) →
 *   [重新生成 | 放弃 | 确认发布]. Regenerate overwrites the diary's single
 *   unpublished card server-side (upsert). Publish → /share/:shareId link +
 *   copy button. anonymize 502/timeout → in-modal error + 重新生成 (plan §4).
 * 放弃 simply discards the preview (unpublished cards have no shareId and are
 * invisible; no delete endpoint needed).
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { generateCard, publishCard } from '../api/client';
import type { Card } from '../api/client';
import './pages.css';

type Phase = 'loading' | 'preview' | 'error' | 'published';

export interface CardPreviewModalProps {
  diaryId: string;
  onClose: () => void;
}

export default function CardPreviewModal({
  diaryId,
  onClose,
}: CardPreviewModalProps) {
  const [phase, setPhase] = useState<Phase>('loading');
  const [card, setCard] = useState<Card | null>(null);
  const [errorText, setErrorText] = useState('');
  const [shareId, setShareId] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  const generate = useCallback(async () => {
    setPhase('loading');
    setErrorText('');
    try {
      const next = await generateCard(diaryId);
      setCard(next);
      setPhase('preview');
    } catch (err) {
      // anonymize 502 (format/timeout) and network errors both land here:
      // show the friendly message inside the modal with a regenerate button.
      setErrorText(
        err instanceof Error && err.message
          ? err.message
          : '卡片生成失败了，请再试一次。',
      );
      setPhase('error');
    }
  }, [diaryId]);

  useEffect(() => {
    void generate();
  }, [generate]);

  useEffect(
    () => () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    },
    [],
  );

  const handlePublish = async () => {
    if (!card || publishing) return;
    setPublishing(true);
    try {
      const res = await publishCard(card.id);
      setShareId(res.shareId);
      setPhase('published');
    } catch (err) {
      setErrorText(
        err instanceof Error && err.message
          ? err.message
          : '发布失败了，请再试一次。',
      );
      setPhase('error');
    } finally {
      setPublishing(false);
    }
  };

  const shareUrl =
    shareId !== null ? `${window.location.origin}/share/${shareId}` : '';

  const handleCopy = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard unavailable (e.g. non-secure context) — the link stays
      // selectable in the input below, so the user can copy manually.
      setCopied(false);
    }
  };

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true">
      <div className="modal">
        <h2 className="modal-title">
          {phase === 'published' ? '卡片已发布' : '匿名卡片预览'}
        </h2>

        {phase === 'loading' && (
          <p className="modal-status">正在轻轻改写这一天……</p>
        )}

        {phase === 'error' && (
          <>
            <p className="modal-error">{errorText}</p>
            <div className="modal-actions">
              <button type="button" className="ghost-btn" onClick={onClose}>
                放弃
              </button>
              <button
                type="button"
                className="primary-btn"
                onClick={() => void generate()}
              >
                重新生成
              </button>
            </div>
          </>
        )}

        {(phase === 'preview' || phase === 'published') && card && (
          <div className="anon-card">
            <h3 className="anon-card-title">{card.title}</h3>
            <p className="anon-card-content">{card.content}</p>
            <p className="anon-card-footer">
              <span>来自一位匿名朋友的今天</span>
            </p>
          </div>
        )}

        {phase === 'preview' && (
          <div className="modal-actions">
            <button
              type="button"
              className="ghost-btn"
              disabled={publishing}
              onClick={onClose}
            >
              放弃
            </button>
            <button
              type="button"
              className="ghost-btn"
              disabled={publishing}
              onClick={() => void generate()}
            >
              重新生成
            </button>
            <button
              type="button"
              className="primary-btn"
              disabled={publishing}
              onClick={() => void handlePublish()}
            >
              {publishing ? '发布中……' : '确认发布'}
            </button>
          </div>
        )}

        {phase === 'published' && (
          <>
            <div className="share-link-row">
              <input
                className="share-link-input"
                readOnly
                value={shareUrl}
                onFocus={(e) => e.currentTarget.select()}
                aria-label="分享链接"
              />
              <button
                type="button"
                className="primary-btn"
                onClick={() => void handleCopy()}
              >
                {copied ? '已复制' : '复制链接'}
              </button>
            </div>
            <div className="modal-actions">
              <button type="button" className="ghost-btn" onClick={onClose}>
                完成
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
