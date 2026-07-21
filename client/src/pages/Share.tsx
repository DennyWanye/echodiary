/**
 * Share (Task 11 / AC-9): public no-login page for a published anonymous
 * card at /share/:shareId. Renders title + content + "来自一位匿名朋友的今天"
 * footer. API 404 → friendly "这张卡片不存在或已收回" page. The API response
 * is a whitelisted {title, content, publishedAt} — no diary id, no原文.
 */

import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ApiError, getSharedCard } from '../api/client';
import type { SharedCard } from '../api/client';
import './pages.css';

type Phase = 'loading' | 'ok' | 'notfound' | 'error';

function formatDay(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('zh-CN', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

export default function Share() {
  const { shareId } = useParams<{ shareId: string }>();
  const [phase, setPhase] = useState<Phase>('loading');
  const [card, setCard] = useState<SharedCard | null>(null);

  useEffect(() => {
    if (!shareId) {
      setPhase('notfound');
      return;
    }
    let cancelled = false;
    setPhase('loading');
    setCard(null);
    getSharedCard(shareId)
      .then((c) => {
        if (cancelled) return;
        setCard(c);
        setPhase('ok');
      })
      .catch((err) => {
        if (cancelled) return;
        setPhase(
          err instanceof ApiError && err.status === 404 ? 'notfound' : 'error',
        );
      });
    return () => {
      cancelled = true;
    };
  }, [shareId]);

  return (
    <main className="page-share">
      <span className="page-share-brand">回声日记</span>

      {phase === 'loading' && <p className="page-note">正在展开这张卡片……</p>}

      {phase === 'notfound' && (
        <div className="page-share-missing">
          <h1>这张卡片不存在或已收回</h1>
          <p>它也许被主人悄悄收了回去。</p>
        </div>
      )}

      {phase === 'error' && (
        <div className="page-share-missing">
          <h1>卡片暂时打不开</h1>
          <p>网络好像不太顺，稍后再试试吧。</p>
        </div>
      )}

      {phase === 'ok' && card && (
        <article className="anon-card">
          <h1 className="anon-card-title">{card.title}</h1>
          <p className="anon-card-content">{card.content}</p>
          <p className="anon-card-footer">
            <span>来自一位匿名朋友的今天</span>
            {card.publishedAt && <span>{formatDay(card.publishedAt)}</span>}
          </p>
        </article>
      )}
    </main>
  );
}
