/**
 * Hand-drawn tarot art (AC-20): one pure-SVG line glyph per archetype key in
 * tarotArchetypes.ts, plus the shared card back. No emoji, no bitmaps, no
 * external assets — thin gold/moon-white strokes on a deep ground so every
 * card reads as one deck.
 *
 * Styling lives in pages/tarot.css (classes prefixed `tarot-`).
 */
import type { ArchetypeKey, TarotCard } from '../tarotArchetypes';
import { TAROT_ARCHETYPES } from '../tarotArchetypes';

/* ------------------------------------------------------------------ glyphs */

/** The 14 archetype symbols. Each draws inside a 120x120 box, stroke-only. */
function Glyph({ archetype }: { archetype: ArchetypeKey }) {
  switch (archetype) {
    case 'moon': // 月相
      return (
        <>
          <path
            className="s-1"
            d="M78 26 A38 38 0 1 0 78 94 A31 31 0 1 1 78 26 Z"
          />
          <circle className="s-2" cx="30" cy="104" r="4.5" />
          <circle className="s-2 fillnone" cx="60" cy="110" r="4.5" />
          <circle className="s-2" cx="90" cy="104" r="4.5" />
          <circle className="s-3" cx="88" cy="34" r="2" />
        </>
      );
    case 'star': // 星轨
      return (
        <>
          <ellipse className="s-2" cx="60" cy="60" rx="48" ry="18" transform="rotate(-22 60 60)" />
          <ellipse className="s-3" cx="60" cy="60" rx="46" ry="16" transform="rotate(36 60 60)" />
          <path className="s-1" d="M60 34 L66 54 L86 60 L66 66 L60 86 L54 66 L34 60 L54 54 Z" />
          <circle className="s-2" cx="100" cy="44" r="2.5" />
          <circle className="s-2" cx="22" cy="76" r="2" />
        </>
      );
    case 'lighthouse': // 灯塔
      return (
        <>
          <path className="s-1" d="M46 98 L52 44 L68 44 L74 98 Z" />
          <rect className="s-1" x="52" y="28" width="16" height="16" rx="2" />
          <path className="s-1" d="M47 28 L60 15 L73 28" />
          <path className="s-3" d="M52 33 L16 22 M68 33 L104 22 M52 40 L18 44 M68 40 L102 44" />
          <path className="s-2" d="M48 62 L72 62 M47 78 L73 78 M36 98 L84 98" />
          <path className="s-2" d="M18 108 q11 -7 22 0 t22 0 t22 0 t18 0" />
        </>
      );
    case 'river': // 溪流
      return (
        <>
          <path className="s-1" d="M26 12 C 44 44, 30 74, 54 110" />
          <path className="s-1" d="M76 10 C 92 46, 74 78, 98 110" />
          <path className="s-3" d="M52 26 C 66 54, 52 80, 74 108" />
          <circle className="s-2" cx="46" cy="60" r="4" />
          <circle className="s-2" cx="72" cy="82" r="3" />
          <path className="s-3" d="M36 34 q8 6 16 0 M60 66 q8 6 16 0" />
        </>
      );
    case 'mountain': // 山径
      return (
        <>
          <path className="s-1" d="M10 100 L42 42 L58 66 L82 26 L110 100" />
          <path className="s-2 dash" d="M30 100 C 50 88, 40 70, 58 62 C 74 55, 70 42, 82 30" />
          <circle className="s-3" cx="98" cy="28" r="9" />
          <path className="s-3" d="M10 100 L110 100" />
        </>
      );
    case 'key': // 钥匙
      return (
        <>
          <circle className="s-1" cx="42" cy="42" r="17" />
          <circle className="s-2" cx="42" cy="42" r="7" />
          <path className="s-1" d="M54 54 L96 96" />
          <path className="s-1" d="M74 74 L86 62 M84 84 L96 72" />
          <circle className="s-3" cx="98" cy="98" r="2.5" />
        </>
      );
    case 'mirror': // 镜面
      return (
        <>
          <ellipse className="s-1" cx="60" cy="50" rx="31" ry="39" />
          <ellipse className="s-2" cx="60" cy="50" rx="24" ry="31" />
          <path className="s-1" d="M60 89 L60 104" />
          <path className="s-1" d="M40 110 q20 -10 40 0" />
          <path className="s-3" d="M45 40 C 50 29, 62 25, 71 30 M44 54 C 46 48, 50 44, 55 42" />
        </>
      );
    case 'door': // 门扉
      return (
        <>
          <path className="s-1" d="M33 102 L33 46 A27 27 0 0 1 87 46 L87 102" />
          <path className="s-2" d="M42 102 L42 49 A18 18 0 0 1 78 49 L78 102" />
          <circle className="s-1" cx="71" cy="76" r="3.5" />
          <path className="s-3" d="M87 102 L108 102 L92 58 Z" />
          <path className="s-1" d="M20 102 L100 102" />
        </>
      );
    case 'flame': // 火种
      return (
        <>
          <path
            className="s-1"
            d="M58 14 C 66 34, 84 44, 80 64 A20 20 0 0 1 40 66 C 40 54, 49 47, 48 34 C 52 43, 57 40, 58 14 Z"
          />
          <path
            className="s-2"
            d="M62 46 C 66 58, 70 64, 65 72 A10 10 0 0 1 53 66 C 53 58, 59 55, 62 46 Z"
          />
          <path className="s-2" d="M26 92 q34 20 68 0" />
          <circle className="s-3" cx="32" cy="36" r="2.5" />
          <circle className="s-3" cx="92" cy="42" r="2" />
          <circle className="s-3" cx="26" cy="62" r="2" />
        </>
      );
    case 'anchor': // 船锚
      return (
        <>
          <circle className="s-1" cx="60" cy="22" r="9" />
          <path className="s-1" d="M60 31 L60 96" />
          <path className="s-1" d="M34 44 L86 44" />
          <path className="s-1" d="M26 66 C 26 96, 44 106, 60 97 C 76 106, 94 96, 94 66" />
          <path className="s-2" d="M18 60 L26 66 L35 61 M102 60 L94 66 L85 61" />
        </>
      );
    case 'web': // 织网
      return (
        <>
          <path
            className="s-2"
            d="M60 60 L102 60 M60 60 L90 90 M60 60 L60 102 M60 60 L30 90 M60 60 L18 60 M60 60 L30 30 M60 60 L60 18 M60 60 L90 30"
          />
          <polygon className="s-3" points="76,60 71,71 60,76 49,71 44,60 49,49 60,44 71,49" />
          <polygon className="s-2" points="88,60 80,80 60,88 40,80 32,60 40,40 60,32 80,40" />
          <polygon className="s-1" points="102,60 90,90 60,102 30,90 18,60 30,30 60,18 90,30" />
          <circle className="s-1 fill" cx="60" cy="60" r="3" />
        </>
      );
    case 'seed': // 种子
      return (
        <>
          <path className="s-3 dash" d="M14 78 L106 78" />
          <ellipse className="s-1" cx="60" cy="90" rx="11" ry="14" />
          <path className="s-1" d="M60 76 C 60 60, 60 48, 60 32" />
          <path className="s-2" d="M60 58 C 44 58, 35 47, 37 34 C 52 34, 60 45, 60 58 Z" />
          <path className="s-2" d="M60 48 C 76 48, 85 39, 83 26 C 68 26, 60 35, 60 48 Z" />
          <path className="s-3" d="M55 102 C 49 110, 44 110, 39 114 M65 102 C 71 110, 76 110, 81 114" />
        </>
      );
    case 'bridge': // 桥
      return (
        <>
          <path className="s-1" d="M8 54 L112 54" />
          <path className="s-1" d="M26 88 A34 34 0 0 1 94 88" />
          <path className="s-2" d="M40 60 L40 54 M60 54 L60 54.5 M80 60 L80 54 M50 55 L50 55" />
          <path className="s-2" d="M8 54 L8 96 M26 54 L26 90 M94 54 L94 90 M112 54 L112 96" />
          <path className="s-3" d="M14 104 q12 -6 24 0 t24 0 t24 0 t20 0" />
          <path className="s-3" d="M22 114 q12 -6 24 0 t24 0 t24 0" />
        </>
      );
    case 'lantern': // 提灯
      return (
        <>
          <path className="s-1" d="M45 24 A16 12 0 0 1 75 24" />
          <path className="s-1" d="M38 32 L82 32 L73 42 L47 42 Z" />
          <path className="s-1" d="M47 42 L43 84 L77 84 L73 42" />
          <path className="s-1" d="M39 84 L81 84 L78 96 L42 96 Z" />
          <path
            className="s-2"
            d="M60 52 C 67 61, 70 67, 64 74 A7.5 7.5 0 0 1 54 68 C 54 61, 57 57, 60 52 Z"
          />
          <path className="s-3" d="M28 58 L18 54 M92 58 L102 54 M28 74 L18 78 M92 74 L102 78" />
        </>
      );
  }
}

/** Shared card back: star-and-crescent lattice, same stroke language. */
export function TarotCardBack({ label }: { label?: string }) {
  return (
    <div className="tarot-back">
      <svg viewBox="0 0 120 190" className="tarot-back-svg" aria-hidden="true">
        <rect className="s-2" x="7" y="7" width="106" height="176" rx="9" />
        <rect className="s-3" x="14" y="14" width="92" height="162" rx="6" />
        <g className="tarot-back-mark">
          <polygon className="s-3" points="60,52 96,95 60,138 24,95" />
          <polygon className="s-2" points="60,66 84,95 60,124 36,95" />
          <path className="s-1" d="M67 82 A15 15 0 1 0 67 108 A12 12 0 1 1 67 82 Z" />
          <circle className="s-3" cx="60" cy="30" r="3" />
          <circle className="s-3" cx="60" cy="160" r="3" />
          <path className="s-3" d="M24 95 L10 95 M96 95 L110 95" />
        </g>
      </svg>
      {label ? <span className="tarot-back-label">{label}</span> : null}
    </div>
  );
}

/** Face of a revealed card: glyph + title + upright/reversed + keywords. */
export default function TarotCardFace({ card }: { card: TarotCard }) {
  const meta = TAROT_ARCHETYPES[card.archetype];
  return (
    <div className="tarot-face" data-reversed={!card.upright}>
      {/* Only the drawn symbol flips for a reversed card — a real tarot face
          carries no text, and rotating the Chinese title would make the card
          unreadable. The 逆位 badge plus the inverted art carry the signal. */}
      <div className="tarot-face-art">
        <div className="tarot-face-rail tarot-face-rail--top">{meta.name}</div>
        <svg viewBox="0 0 120 120" className="tarot-glyph" aria-hidden="true">
          <Glyph archetype={card.archetype} />
        </svg>
      </div>
      <div className="tarot-face-text">
        <div className="tarot-face-title">{card.title}</div>
        <div className="tarot-face-keys">
          {card.keywords.slice(0, 4).map((k) => (
            <span key={k}>{k}</span>
          ))}
        </div>
        <div className="tarot-face-rail tarot-face-rail--bottom" />
      </div>
      <span className="tarot-face-badge" data-reversed={!card.upright}>
        {card.upright ? '正位' : '逆位'}
      </span>
    </div>
  );
}
