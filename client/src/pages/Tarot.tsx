/**
 * 塔罗画像 / tarot portrait ritual page (AC-19 data, AC-20 ceremony).
 *
 * Phases: intro → shuffling (POST runs behind the shuffle) → drawing
 * (user picks 3 of 8 backs, each flies into a slot) → revealing (3D flip per
 * card) → summary. All motion is CSS; `prefers-reduced-motion` collapses the
 * durations without removing a single step.
 *
 * This page talks to the API directly with fetch (same-origin `/api/...`,
 * proxied by vite) instead of api/client.ts, which is owned elsewhere.
 * Dev-only escape hatch: append `?mock=1` to drive the whole ritual off a
 * built-in fake reading while the backend is still landing.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import TarotCardFace, { TarotCardBack } from '../components/TarotCardFace';
import type { TarotReading } from '../tarotArchetypes';
import './tarot.css';

type Phase = 'intro' | 'shuffling' | 'drawing' | 'revealing' | 'summary';
type ErrCode = 'not_enough_diaries' | 'llm_failed';
type ReadingResult = { ok: true; reading: TarotReading } | { ok: false; code: string };

const DECK_SIZE = 8;

const REDUCED =
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const SHUFFLE_MS = REDUCED ? 400 : 2100;
const FLIGHT_MS = REDUCED ? 140 : 680;
const STEP_MS = REDUCED ? 80 : 420;

/** dev-only: `?mock=1` drives the ritual without a live backend. */
const MOCK =
  import.meta.env.DEV &&
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('mock') === '1';

const MOCK_READING: TarotReading = {
  cards: [
    {
      archetype: 'lighthouse',
      title: '深夜的灯塔',
      upright: true,
      keywords: ['守望', '责任', '不肯熄的光'],
      reading:
        '你反复写到那些替别人扛着的夜晚——同事的方案、家里的电话、朋友半夜的消息。你习惯做那个亮着的人，哪怕自己那侧一直是暗的。',
    },
    {
      archetype: 'river',
      title: '改道的溪流',
      upright: false,
      keywords: ['迟疑', '绕行', '被推着走'],
      reading:
        '逆位的溪流出现在你近来的犹豫里：你说过"再等等看"，也说过"算了先这样"。水没有停，只是拐了个你自己也没想清楚的弯。',
    },
    {
      archetype: 'seed',
      title: '埋着的种子',
      upright: true,
      keywords: ['酝酿', '未说出口', '慢'],
      reading:
        '你提过几次那个"想做但还没开始"的念头，从没展开写。它一直在，只是被你放在很深的地方，等一个不那么忙的季节。',
    },
  ],
  summary:
    '这三张牌合起来是一个守夜人的样子：你把光留给别人，把犹豫留给自己，把想做的事埋进土里等一个更合适的时候。你的日记里几乎没有抱怨，只有推迟。也许可以试着把其中一件事，从"等等看"挪到这个星期。',
  diaryCount: 7,
  drawnAt: new Date().toISOString(),
};

/** Safe JSON read — the backend may 404 with HTML before it is wired up. */
async function readJson(res: Response): Promise<Record<string, unknown>> {
  try {
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return {};
  }
}

async function requestReading(method: 'GET' | 'POST'): Promise<ReadingResult> {
  try {
    const res = await fetch('/api/tarot', {
      method,
      headers: { Accept: 'application/json' },
    });
    const body = await readJson(res);
    if (res.ok && body.reading) {
      return { ok: true, reading: body.reading as TarotReading };
    }
    const code = typeof body.error === 'string' ? body.error : '';
    if (res.status === 404) return { ok: false, code: code || 'not_drawn' };
    if (res.status === 409) return { ok: false, code: code || 'not_enough_diaries' };
    return { ok: false, code: code || 'llm_failed' };
  } catch {
    return { ok: false, code: 'llm_failed' };
  }
}

export default function Tarot() {
  const [phase, setPhase] = useState<Phase>('intro');
  const [reading, setReading] = useState<TarotReading | null>(null);
  const [hasCache, setHasCache] = useState(false);
  const [booting, setBooting] = useState(true);
  const [err, setErr] = useState<ErrCode | null>(null);

  /** deck indices the user clicked, in order */
  const [taken, setTaken] = useState<number[]>([]);
  /** how many of those finished their flight into a slot */
  const [settled, setSettled] = useState(0);
  const [flip, setFlip] = useState<boolean[]>([false, false, false]);
  const [fly, setFly] = useState<CSSProperties | null>(null);

  const slotRefs = useRef<(HTMLDivElement | null)[]>([]);
  const summaryRef = useRef<HTMLElement | null>(null);
  const timers = useRef<number[]>([]);

  const later = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(fn, ms);
    timers.current.push(id);
  }, []);

  useEffect(
    () => () => {
      timers.current.forEach((id) => window.clearTimeout(id));
    },
    [],
  );

  /* -------- boot: reuse today's cached reading if the backend has one ----- */
  useEffect(() => {
    let alive = true;
    void (async () => {
      if (MOCK) {
        if (alive) {
          setReading(MOCK_READING);
          setHasCache(true);
          setBooting(false);
        }
        return;
      }
      const r = await requestReading('GET');
      if (!alive) return;
      if (r.ok) {
        setReading(r.reading);
        setHasCache(true);
      }
      setBooting(false);
    })();
    return () => {
      alive = false;
    };
  }, []);

  /* ------------------------------- the ritual ---------------------------- */
  const begin = useCallback(
    (force: boolean) => {
      setErr(null);
      setTaken([]);
      setSettled(0);
      setFlip([false, false, false]);
      setFly(null);
      setPhase('shuffling');

      const cached = !force && reading != null ? reading : null;
      const wait = new Promise<void>((res) => {
        window.setTimeout(res, SHUFFLE_MS);
      });

      void (async () => {
        let result: ReadingResult;
        if (cached) result = { ok: true, reading: cached };
        else if (MOCK) result = { ok: true, reading: MOCK_READING };
        else result = await requestReading('POST');
        await wait;
        if (result.ok) {
          setReading(result.reading);
          setHasCache(true);
          setPhase('drawing');
        } else {
          setErr(result.code === 'not_enough_diaries' ? 'not_enough_diaries' : 'llm_failed');
          setPhase('intro');
        }
      })();
    },
    [reading],
  );

  const pick = useCallback(
    (deckIndex: number, el: HTMLElement) => {
      if (fly || taken.includes(deckIndex) || taken.length >= 3) return;
      const slot = slotRefs.current[taken.length];
      setTaken((t) => [...t, deckIndex]);
      if (!slot) {
        setSettled((s) => s + 1);
        return;
      }
      const from = el.getBoundingClientRect();
      const to = slot.getBoundingClientRect();
      setFly({
        left: from.left,
        top: from.top,
        width: from.width,
        height: from.height,
        ['--fx' as string]: `${to.left + to.width / 2 - (from.left + from.width / 2)}px`,
        ['--fy' as string]: `${to.top + to.height / 2 - (from.top + from.height / 2)}px`,
        ['--fs' as string]: `${to.width / from.width}`,
        ['--fd' as string]: `${FLIGHT_MS}ms`,
      } as CSSProperties);
      later(() => {
        setFly(null);
        setSettled((s) => s + 1);
      }, FLIGHT_MS);
    },
    [fly, taken, later],
  );

  useEffect(() => {
    if (phase === 'drawing' && settled >= 3) {
      const id = window.setTimeout(() => setPhase('revealing'), STEP_MS);
      timers.current.push(id);
    }
  }, [phase, settled]);

  useEffect(() => {
    if (phase === 'revealing' && flip.every(Boolean)) {
      const id = window.setTimeout(() => setPhase('summary'), STEP_MS + 300);
      timers.current.push(id);
    }
  }, [phase, flip]);

  /** bring the portrait into view once it lands */
  useEffect(() => {
    if (phase !== 'summary') return;
    const id = window.setTimeout(() => {
      summaryRef.current?.scrollIntoView({
        behavior: REDUCED ? 'auto' : 'smooth',
        block: 'center',
      });
    }, 120);
    timers.current.push(id);
  }, [phase]);

  const reveal = (i: number) =>
    setFlip((f) => (f[i] ? f : f.map((v, j) => (j === i ? true : v))));

  /* -------------------------------- render -------------------------------- */
  const cards = reading?.cards ?? [];
  const showBoard = phase === 'drawing' || phase === 'revealing' || phase === 'summary';

  return (
    <main className="tarot-page" data-phase={phase} data-testid="tarot-page">
      <div className="tarot-sky" aria-hidden="true">
        <span className="tarot-dust d1" />
        <span className="tarot-dust d2" />
        <span className="tarot-dust d3" />
        <span className="tarot-glow" />
      </div>

      <header className="tarot-head">
        <Link to="/" className="tarot-back-link">
          ← 回到设备
        </Link>
        <span className="tarot-phase-tag" data-testid="tarot-phase">
          {phase}
        </span>
      </header>

      {/* ------------------------------- intro ------------------------------ */}
      {phase === 'intro' && (
        <section className="tarot-intro" data-testid="tarot-intro">
          <h1 className="tarot-title">回声塔罗</h1>
          <p className="tarot-lead">让这些日子里说过的话，替你抽三张牌。</p>

          {err === 'not_enough_diaries' && (
            <div className="tarot-alert" data-testid="tarot-error">
              <p>日记还太少，先去多说几天吧。</p>
              <Link className="tarot-btn" to="/">
                回到设备
              </Link>
            </div>
          )}
          {err === 'llm_failed' && (
            <div className="tarot-alert" data-testid="tarot-error">
              <p>牌面没有显现，再试一次。</p>
              <button className="tarot-btn" type="button" onClick={() => begin(true)}>
                重试
              </button>
            </div>
          )}

          {!err && (
            <>
              {booting ? (
                <p className="tarot-note" data-testid="tarot-booting">
                  正在取回你的牌……
                </p>
              ) : (
                <div className="tarot-actions">
                  <button
                    className="tarot-btn tarot-btn--primary"
                    type="button"
                    onClick={() => begin(false)}
                    data-testid="tarot-start"
                  >
                    开始
                  </button>
                  {hasCache && (
                    <button className="tarot-btn" type="button" onClick={() => begin(true)}>
                      重新抽牌
                    </button>
                  )}
                </div>
              )}
              <p className="tarot-note">
                牌面由你写下的日记生成——不占卜将来，只映照此刻的你。
                {hasCache && reading ? `（已有一份画像，取自 ${reading.diaryCount} 篇日记）` : ''}
              </p>
            </>
          )}
        </section>
      )}

      {/* ------------------------------ shuffling --------------------------- */}
      {phase === 'shuffling' && (
        <section className="tarot-shuffle" data-testid="tarot-shuffling">
          <div className="tarot-shuffle-stack">
            {[0, 1, 2, 3, 4].map((i) => (
              <div
                className="tarot-shuffle-card"
                key={i}
                style={{ ['--i' as string]: i } as CSSProperties}
              >
                <TarotCardBack />
              </div>
            ))}
          </div>
          <p className="tarot-lead">洗牌中……</p>
          <p className="tarot-note">把心里那件事，再想一遍。</p>
        </section>
      )}

      {/* ------------------- drawing / revealing / summary ------------------ */}
      {showBoard && (
        <section className="tarot-board">
          {phase === 'drawing' && (
            <>
              <p className="tarot-lead">凭直觉，选三张。</p>
              <p className="tarot-note" data-testid="tarot-picked">
                已选 {settled} / 3
              </p>
              <div className="tarot-fan" data-testid="tarot-fan">
                {Array.from({ length: DECK_SIZE }, (_, i) => i)
                  .filter((i) => !taken.includes(i))
                  .map((i) => (
                    <button
                      key={i}
                      type="button"
                      className="tarot-fan-card"
                      data-testid="tarot-deck-card"
                      style={
                        { ['--i' as string]: i, ['--n' as string]: DECK_SIZE } as CSSProperties
                      }
                      onClick={(e) => pick(i, e.currentTarget)}
                      aria-label={`抽第 ${settled + 1} 张牌`}
                    >
                      <TarotCardBack />
                    </button>
                  ))}
              </div>
            </>
          )}

          {phase === 'revealing' && <p className="tarot-lead">一张一张翻开它们。</p>}
          {phase === 'summary' && <p className="tarot-lead">三张牌都在这里了。</p>}

          <div className="tarot-slots" data-testid="tarot-slots">
            {[0, 1, 2].map((i) => {
              const filled = i < settled;
              const card = cards[i];
              const canFlip = phase !== 'drawing' && !!card;
              return (
                <div className="tarot-slot" key={i}>
                  <div
                    className="tarot-slot-frame"
                    ref={(el) => {
                      slotRefs.current[i] = el;
                    }}
                    data-filled={filled}
                    data-testid="tarot-slot"
                  >
                    {filled && card ? (
                      <button
                        type="button"
                        className="tarot-card"
                        data-testid="tarot-card"
                        data-flipped={flip[i]}
                        data-archetype={card.archetype}
                        disabled={!canFlip || flip[i]}
                        onClick={() => reveal(i)}
                        aria-label={flip[i] ? card.title : `翻开第 ${i + 1} 张牌`}
                      >
                        <div className="tarot-card-inner">
                          <div className="tarot-card-side tarot-card-side--back">
                            <TarotCardBack label={`第 ${i + 1} 张`} />
                          </div>
                          <div className="tarot-card-side tarot-card-side--front">
                            <TarotCardFace card={card} />
                          </div>
                        </div>
                      </button>
                    ) : (
                      <span className="tarot-slot-hint">{i + 1}</span>
                    )}
                  </div>
                  {card && flip[i] && (
                    <p className="tarot-reading" data-testid="tarot-reading">
                      {card.reading}
                    </p>
                  )}
                </div>
              );
            })}
          </div>

          {phase === 'summary' && reading && (
            <section className="tarot-summary" data-testid="tarot-summary" ref={summaryRef}>
              <h2>你的画像</h2>
              <p>{reading.summary}</p>
              <p className="tarot-note">
                取自 {reading.diaryCount} 篇日记 ·{' '}
                {new Date(reading.drawnAt).toLocaleString('zh-CN')}
              </p>
              <div className="tarot-actions">
                <button
                  className="tarot-btn tarot-btn--primary"
                  type="button"
                  onClick={() => begin(true)}
                  data-testid="tarot-redraw"
                >
                  重新抽牌
                </button>
                <Link className="tarot-btn" to="/">
                  回到设备
                </Link>
              </div>
            </section>
          )}
        </section>
      )}

      {/* the card in flight, drawn above everything */}
      {fly && (
        <div className="tarot-fly" style={fly} aria-hidden="true">
          <TarotCardBack />
        </div>
      )}
    </main>
  );
}
