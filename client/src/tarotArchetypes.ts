/**
 * Shared tarot archetype contract (AC-19/20).
 *
 * The model may only pick keys from this list, so every card the backend
 * returns has hand-drawn SVG art on the front end. Adding an archetype means
 * adding art in TarotCardFace — never let the model invent free-form symbols.
 * Mirror of the list embedded in server/src/prompts.ts (TAROT_PROMPT).
 */
export const TAROT_ARCHETYPES = {
  moon: { name: '月相', hint: '情绪的潮汐、夜里的心事' },
  star: { name: '星轨', hint: '长期的方向感与微光' },
  lighthouse: { name: '灯塔', hint: '为他人守着的那点光' },
  river: { name: '溪流', hint: '顺势而流、变化中的自我' },
  mountain: { name: '山径', hint: '缓慢的攀爬与耐力' },
  key: { name: '钥匙', hint: '尚未打开的可能性' },
  mirror: { name: '镜面', hint: '自省与自我审视' },
  door: { name: '门扉', hint: '正在发生的转折' },
  flame: { name: '火种', hint: '被压着但没熄的热情' },
  anchor: { name: '船锚', hint: '稳住自己的那件事' },
  web: { name: '织网', hint: '人际的牵连与责任' },
  seed: { name: '种子', hint: '尚在酝酿的改变' },
  bridge: { name: '桥', hint: '连接两种生活的过渡' },
  lantern: { name: '提灯', hint: '在不确定里独自摸索' },
} as const;

export type ArchetypeKey = keyof typeof TAROT_ARCHETYPES;

export const ARCHETYPE_KEYS = Object.keys(TAROT_ARCHETYPES) as ArchetypeKey[];

export function isArchetypeKey(k: string): k is ArchetypeKey {
  return k in TAROT_ARCHETYPES;
}

export interface TarotCard {
  archetype: ArchetypeKey;
  /** Model-authored card title, e.g. "深夜的灯塔". */
  title: string;
  /** true = upright, false = reversed. */
  upright: boolean;
  keywords: string[];
  /** Reading grounded in the user's actual diaries. */
  reading: string;
}

export interface TarotReading {
  cards: TarotCard[];
  /** Overall portrait paragraph. */
  summary: string;
  diaryCount: number;
  drawnAt: string;
}
