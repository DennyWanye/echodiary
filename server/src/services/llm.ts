import OpenAI from 'openai';
import { env } from '../env.js';
import {
  ANONYMIZER_PROMPT,
  DAILY_PROMPT_PROMPT,
  MOOD_PROMPT,
  WEEKLY_PROMPT,
  TAROT_PROMPT,
  TAROT_ARCHETYPE_KEYS,
  customListenerPrompt,
  listenerPrompt,
  type Persona,
} from '../prompts.js';

export type { Persona } from '../prompts.js';

// ---------- errors ----------

export class LlmTimeoutError extends Error {
  constructor(message = 'LLM call timed out') {
    super(message);
    this.name = 'LlmTimeoutError';
  }
}

export class LlmFormatError extends Error {
  constructor(message = 'LLM returned unparseable output') {
    super(message);
    this.name = 'LlmFormatError';
  }
}

// ---------- types / constants ----------

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface AnonymizedCard {
  title: string;
  content: string;
}

const FIRST_TOKEN_TIMEOUT_MS = 15_000;
const NON_STREAM_TIMEOUT_MS = 20_000;
const MOCK_TOKEN_INTERVAL_MS = 50;

// Call counter logs — verification scripts assert cache hits by counting these lines.
const callCounts: Record<string, number> = {
  respond: 0,
  anonymize: 0,
  dailyPrompt: 0,
  weeklyEcho: 0,
  classifyMood: 0,
  drawTarot: 0,
};
function logCall(
  name: 'respond' | 'anonymize' | 'dailyPrompt' | 'weeklyEcho' | 'classifyMood' | 'drawTarot',
): void {
  callCounts[name] = (callCounts[name] ?? 0) + 1;
  console.log(`[llm] ${name} call #${callCounts[name]} (mock=${env.LLM_MOCK || 'off'})`);
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// ---------- openai client (lazy; not constructed in mock mode) ----------

let _client: OpenAI | null = null;
function client(): OpenAI {
  if (!_client) {
    const base = env.OPENAI_BASE_URL.replace(/\/+$/, '');
    _client = new OpenAI({
      apiKey: env.OPENAI_API_KEY,
      baseURL: /\/v1$/.test(base) ? base : `${base}/v1`,
    });
  }
  return _client;
}

// ---------- first-token timeout wrapper ----------

async function* withFirstTokenTimeout(
  source: AsyncIterable<string>,
  ms: number,
): AsyncGenerator<string> {
  const it = source[Symbol.asyncIterator]();
  let timer: NodeJS.Timeout | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new LlmTimeoutError(`no first token within ${ms}ms`)),
        ms,
      );
    });
    const first = await Promise.race([it.next(), timeout]);
    clearTimeout(timer);
    timer = undefined;
    if (first.done) return;
    yield first.value;
    // After the first token, consume the stream normally (no per-token timeout).
    while (true) {
      const next = await it.next();
      if (next.done) return;
      yield next.value;
    }
  } finally {
    if (timer) clearTimeout(timer);
    void it.return?.();
  }
}

// ---------- mock stubs (LLM_MOCK=1 | stream-error | timeout) ----------

const MOCK_REPLY =
  '听起来今天真的挺累的，一天三个会已经够呛，外卖还送错，换谁都会想直接躺平。现在到家了，你最想先做点什么让自己舒服一点？';

const MOCK_CARD: AnonymizedCard = {
  title: '和同事的一场争执',
  content:
    '今天和一位同事因为工作上的项目起了争执，心里憋着一股火。加上住的事情一直没有着落，感觉生活和工作一起压过来，整个人都烦透了。晚上安静下来想想，其实最想要的不过是一点顺利和安稳。',
};

const MOCK_DAILY_PROMPT = '今天有没有哪个瞬间，让你想找个人说说？';

async function* mockRespondSource(): AsyncGenerator<string> {
  if (env.LLM_MOCK === 'timeout') {
    // First token hangs 16s — the 15s first-token race must fire before this yields.
    await sleep(16_000);
    yield MOCK_REPLY;
    return;
  }
  if (env.LLM_MOCK === 'stream-error') {
    // Two tokens, then a mid-stream interruption (Task 9 stream-error drill).
    yield '听起来';
    await sleep(MOCK_TOKEN_INTERVAL_MS);
    yield '今天';
    await sleep(MOCK_TOKEN_INTERVAL_MS);
    throw new Error('mock stream interrupted');
  }
  // LLM_MOCK=1: fixed reply streamed ~50ms/token.
  const chars = Array.from(MOCK_REPLY);
  for (let i = 0; i < chars.length; i += 2) {
    yield chars.slice(i, i + 2).join('');
    await sleep(MOCK_TOKEN_INTERVAL_MS);
  }
}

// ---------- respond (streaming) ----------

/**
 * Stateful <think>…</think> filter for reasoning models (e.g. qwen3.5):
 * suppresses chain-of-thought deltas so only the real reply streams out.
 * Handles tags split across chunks by buffering partial tag prefixes.
 */
function createThinkFilter(): (delta: string) => string {
  let inThink = false;
  let pending = '';
  return (delta: string): string => {
    let buf = pending + delta;
    pending = '';
    let out = '';
    for (;;) {
      if (inThink) {
        const close = buf.indexOf('</think>');
        if (close < 0) {
          // keep a partial '</think' tail in case the tag spans chunks
          const tail = buf.slice(-8);
          pending = '</think>'.startsWith(tail) || tail.includes('<') ? tail : '';
          return out;
        }
        buf = buf.slice(close + '</think>'.length);
        inThink = false;
      } else {
        const open = buf.indexOf('<think>');
        if (open < 0) {
          const tail = buf.slice(-7);
          const cut = tail.lastIndexOf('<');
          if (cut >= 0 && '<think>'.startsWith(tail.slice(cut))) {
            pending = tail.slice(cut);
            out += buf.slice(0, buf.length - pending.length);
          } else {
            out += buf;
          }
          return out;
        }
        out += buf.slice(0, open);
        buf = buf.slice(open + '<think>'.length);
        inThink = true;
      }
    }
  };
}

/** Strip full <think>…</think> blocks (and a dangling opener) from a whole string. */
export function stripThink(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/g, '').replace(/^[\s\S]*?<\/think>/, '').replace(/<think>[\s\S]*$/, '').trim();
}

/**
 * Qwen-style reasoning models accept `enable_thinking:false` (relay passes it
 * through); other providers may reject unknown params, so gate by model name.
 * The stream-side think-filter below stays as defense in depth.
 */
function thinkingDisableParams(): Record<string, unknown> {
  return /qwen/i.test(env.LLM_MODEL) ? { enable_thinking: false } : {};
}

function systemPromptFor(persona: Persona, customDescription?: string): string {
  // v3 AC-18: custom persona uses the guardrail-wrapped user description; a missing
  // description falls back to friend so an empty custom选择 never breaks the reply.
  if (persona === 'custom') {
    return customDescription ? customListenerPrompt(customDescription) : listenerPrompt('friend');
  }
  return listenerPrompt(persona);
}

async function* realRespondSource(
  history: ChatMessage[],
  persona: Persona,
  customDescription?: string,
): AsyncGenerator<string> {
  const stream = await client().chat.completions.create({
    model: env.LLM_MODEL,
    temperature: 0.7,
    stream: true,
    messages: [
      { role: 'system' as const, content: systemPromptFor(persona, customDescription) },
      ...history,
    ],
    ...thinkingDisableParams(),
  } as Parameters<ReturnType<typeof client>['chat']['completions']['create']>[0] & { stream: true });
  const filter = createThinkFilter();
  // Some providers stream leading whitespace before/after the think block —
  // swallow it until the first visible character of the actual reply.
  let started = false;
  for await (const chunk of stream) {
    const raw = chunk.choices[0]?.delta?.content;
    if (!raw) continue;
    let token = filter(raw);
    if (!started) {
      token = token.replace(/^\s+/, '');
      if (token === '') continue;
      started = true;
    }
    if (token) yield token;
  }
}

/**
 * AC-16/18: persona selects the listener system prompt; default 'friend' = original
 * behavior. persona==='custom' uses customDescription (guardrail-wrapped in prompts.ts).
 */
export function respond(
  history: ChatMessage[],
  persona: Persona = 'friend',
  customDescription?: string,
): AsyncIterable<string> {
  logCall('respond');
  // Mock stub intentionally ignores persona — fixed reply keeps existing assertions green.
  const source = env.LLM_MOCK
    ? mockRespondSource()
    : realRespondSource(history, persona, customDescription);
  return withFirstTokenTimeout(source, FIRST_TOKEN_TIMEOUT_MS);
}

// ---------- non-stream helpers ----------

function isAbortLike(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return (
    err.name === 'AbortError' ||
    err.name === 'TimeoutError' ||
    err.name === 'APIUserAbortError' ||
    /abort|timed? ?out/i.test(err.message)
  );
}

async function nonStreamCompletion(
  systemPrompt: string,
  userMessages: string[],
): Promise<string> {
  try {
    const completion = await client().chat.completions.create(
      {
        model: env.LLM_MODEL,
        messages: [
          { role: 'system' as const, content: systemPrompt },
          ...userMessages.map((content) => ({ role: 'user' as const, content })),
        ],
        ...thinkingDisableParams(),
      } as Parameters<ReturnType<typeof client>['chat']['completions']['create']>[0] & { stream?: false },
      { signal: AbortSignal.timeout(NON_STREAM_TIMEOUT_MS) },
    );
    return stripThink(completion.choices[0]?.message?.content ?? '');
  } catch (err) {
    if (isAbortLike(err)) throw new LlmTimeoutError(`no response within ${NON_STREAM_TIMEOUT_MS}ms`);
    throw err;
  }
}

// ---------- anonymize (JSON output, fence-strip + balanced-brace + one retry) ----------

function extractBalancedJsonObject(raw: string): string | null {
  const start = raw.indexOf('{');
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < raw.length; i++) {
    const ch = raw[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return raw.slice(start, i + 1);
    }
  }
  return null;
}

function parseCardJson(raw: string): AnonymizedCard {
  // 1) strip markdown code fences  2) take first balanced {...} span  3) JSON.parse
  const stripped = raw.replace(/```(?:json)?/gi, '').trim();
  const candidate = extractBalancedJsonObject(stripped);
  if (!candidate) throw new LlmFormatError('no JSON object found in output');
  let parsed: unknown;
  try {
    parsed = JSON.parse(candidate);
  } catch {
    throw new LlmFormatError('JSON.parse failed on extracted object');
  }
  const obj = parsed as { title?: unknown; content?: unknown };
  if (typeof obj.title !== 'string' || typeof obj.content !== 'string' || !obj.title || !obj.content) {
    throw new LlmFormatError('JSON missing string title/content');
  }
  return { title: obj.title, content: obj.content };
}

export async function anonymize(text: string): Promise<AnonymizedCard> {
  logCall('anonymize');
  if (env.LLM_MOCK) return { ...MOCK_CARD };

  const raw = await nonStreamCompletion(ANONYMIZER_PROMPT, [text]);
  try {
    return parseCardJson(raw);
  } catch (err) {
    if (!(err instanceof LlmFormatError)) throw err;
    // Retry once with an explicit JSON-only instruction appended.
    const retryRaw = await nonStreamCompletion(ANONYMIZER_PROMPT, [
      text,
      '只输出 JSON 对象，不要任何其他内容。',
    ]);
    return parseCardJson(retryRaw); // throws LlmFormatError again on failure (route → 502)
  }
}

// ---------- daily prompt ----------

export async function dailyPrompt(): Promise<string> {
  logCall('dailyPrompt');
  if (env.LLM_MOCK) return MOCK_DAILY_PROMPT;
  const raw = await nonStreamCompletion(DAILY_PROMPT_PROMPT, ['请给出今天的开口引子。']);
  const line = raw.trim().replace(/^["'“”‘’]+|["'“”‘’]+$/g, '');
  if (!line) throw new LlmFormatError('empty daily prompt');
  return line;
}

// ---------- weekly echo letter (v2 AC-14, non-stream, 20s timeout + stripThink) ----------

const MOCK_WEEKLY_LETTER = `亲爱的你

这一周我一直在这儿听着。你说过开了一整天会、外卖还送错的那个傍晚，也说过终于把拖了两周的方案搞定、被当众夸奖的那个下午。累的时候你想直接躺平，开心的时候你的声音都在发亮——这些我都记得。

一周里有疲惫也有小小的胜利，它们都被你亲口说出来了，这本身就挺了不起的。下周想说什么，随时开口，我都在。

你的回声`;

/**
 * Generate the weekly echo letter from a digest of the past week's finished diaries.
 * Digest format is built by the route: 【日记N｜日期】 sections of user utterances.
 */
export async function weeklyEcho(digest: string): Promise<string> {
  logCall('weeklyEcho');
  if (env.LLM_MOCK) return MOCK_WEEKLY_LETTER;
  const letter = (await nonStreamCompletion(WEEKLY_PROMPT, [digest])).trim();
  if (!letter) throw new LlmFormatError('empty weekly echo letter');
  return letter;
}

// ---------- mood classification (v2 AC-15, JSON output, same parse strategy as anonymize) ----------

export const MOOD_COLORS = ['joy', 'warm', 'calm', 'tired', 'blue', 'anger', 'misc'] as const;
export type MoodColor = (typeof MOOD_COLORS)[number];

export interface MoodResult {
  color: MoodColor;
  label: string;
}

const MOCK_MOOD: MoodResult = { color: 'calm', label: '平静' };

function parseMoodJson(raw: string): MoodResult {
  // Same pipeline as parseCardJson: strip fences → first balanced {...} → JSON.parse.
  const stripped = raw.replace(/```(?:json)?/gi, '').trim();
  const candidate = extractBalancedJsonObject(stripped);
  if (!candidate) throw new LlmFormatError('no JSON object found in mood output');
  let parsed: unknown;
  try {
    parsed = JSON.parse(candidate);
  } catch {
    throw new LlmFormatError('JSON.parse failed on mood output');
  }
  const obj = parsed as { color?: unknown; label?: unknown };
  if (typeof obj.color !== 'string' || typeof obj.label !== 'string') {
    throw new LlmFormatError('mood JSON missing string color/label');
  }
  const color = obj.color.trim().toLowerCase() as MoodColor;
  if (!MOOD_COLORS.includes(color)) throw new LlmFormatError(`invalid mood color "${obj.color}"`);
  const label = obj.label.trim();
  if (!label) throw new LlmFormatError('empty mood label');
  // Hard cap ≤4 chars: truncate rather than fail — the label is display-only.
  return { color, label: Array.from(label).slice(0, 4).join('') };
}

/**
 * Classify one diary's mood from its concatenated user messages.
 * One retry on format failure, then throws — the caller (fire-and-forget wrapper in
 * services/mood.ts) swallows all errors so finish/lazy-finish never block on this.
 */
export async function classifyMoodText(userText: string): Promise<MoodResult> {
  logCall('classifyMood');
  if (env.LLM_MOCK) return { ...MOCK_MOOD };

  const raw = await nonStreamCompletion(MOOD_PROMPT, [userText]);
  try {
    return parseMoodJson(raw);
  } catch (err) {
    if (!(err instanceof LlmFormatError)) throw err;
    const retryRaw = await nonStreamCompletion(MOOD_PROMPT, [
      userText,
      '只输出 JSON 对象 {"color":"...","label":"..."}，不要任何其他内容。',
    ]);
    return parseMoodJson(retryRaw);
  }
}

// ---------- tarot portrait (v3 AC-19, JSON output, validated) ----------

export interface TarotCardData {
  archetype: string;
  title: string;
  upright: boolean;
  keywords: string[];
  reading: string;
}

export interface TarotReadingData {
  cards: TarotCardData[];
  summary: string;
}

const MOCK_TAROT: TarotReadingData = {
  cards: [
    {
      archetype: 'mirror',
      title: '照见自己',
      upright: true,
      keywords: ['自省', '诚实', '看清'],
      reading:
        '你在日记里一次次回看自己说过的话、做过的决定，像是对着镜子确认此刻的样子。这份愿意审视自己的诚实，是很多人没有的。',
    },
    {
      archetype: 'key',
      title: '未开的锁',
      upright: false,
      keywords: ['犹豫', '未启', '等待'],
      reading:
        '逆位的钥匙对应你反复提起却迟迟没动的那件事。答案其实握在你手里，只是还没决定要不要转动它。',
    },
    {
      archetype: 'bridge',
      title: '过渡的桥',
      upright: true,
      keywords: ['转变', '连接', '在路上'],
      reading:
        '你正站在两种生活之间的桥上——旧的还没放下，新的还没抵达。这种悬着的感觉不好受，但桥本身就意味着你在往前走。',
    },
  ],
  summary:
    '这三张牌合起来是一个正在过渡、也在诚实面对自己的人：你看得清自己，也知道那把钥匙在哪，只是还在桥上斟酌要不要迈出那一步。不着急，站在桥上本身就说明你没有退回去。',
};

function parseTarotJson(raw: string): TarotReadingData {
  const stripped = raw.replace(/```(?:json)?/gi, '').trim();
  const candidate = extractBalancedJsonObject(stripped);
  if (!candidate) throw new LlmFormatError('no JSON object found in tarot output');
  let parsed: unknown;
  try {
    parsed = JSON.parse(candidate);
  } catch {
    throw new LlmFormatError('JSON.parse failed on tarot output');
  }
  const obj = parsed as { cards?: unknown; summary?: unknown };
  if (!Array.isArray(obj.cards) || obj.cards.length !== 3) {
    throw new LlmFormatError('tarot JSON must have exactly 3 cards');
  }
  if (typeof obj.summary !== 'string' || !obj.summary.trim()) {
    throw new LlmFormatError('tarot JSON missing summary');
  }
  const seen = new Set<string>();
  const cards: TarotCardData[] = obj.cards.map((c) => {
    const card = c as Partial<TarotCardData>;
    const archetype = typeof card.archetype === 'string' ? card.archetype.trim().toLowerCase() : '';
    if (!(TAROT_ARCHETYPE_KEYS as readonly string[]).includes(archetype)) {
      throw new LlmFormatError(`invalid tarot archetype "${card.archetype}"`);
    }
    if (seen.has(archetype)) throw new LlmFormatError(`duplicate tarot archetype "${archetype}"`);
    seen.add(archetype);
    if (typeof card.title !== 'string' || !card.title.trim()) {
      throw new LlmFormatError('tarot card missing title');
    }
    if (typeof card.reading !== 'string' || !card.reading.trim()) {
      throw new LlmFormatError('tarot card missing reading');
    }
    const keywords = Array.isArray(card.keywords)
      ? card.keywords.filter((k): k is string => typeof k === 'string' && k.trim() !== '').slice(0, 4)
      : [];
    return {
      archetype,
      title: card.title.trim(),
      upright: card.upright !== false, // default upright unless explicitly false
      keywords,
      reading: card.reading.trim(),
    };
  });
  return { cards, summary: obj.summary.trim() };
}

/**
 * Draw a 3-card tarot portrait from a digest of the user's diaries.
 * One retry on format failure, then throws LlmFormatError (route → 502).
 */
export async function drawTarot(digest: string): Promise<TarotReadingData> {
  logCall('drawTarot');
  if (env.LLM_MOCK) return { cards: MOCK_TAROT.cards.map((c) => ({ ...c })), summary: MOCK_TAROT.summary };

  const raw = await nonStreamCompletion(TAROT_PROMPT, [digest]);
  try {
    return parseTarotJson(raw);
  } catch (err) {
    if (!(err instanceof LlmFormatError)) throw err;
    const retryRaw = await nonStreamCompletion(TAROT_PROMPT, [
      digest,
      '只输出规定格式的 JSON 对象（cards 恰好 3 个、archetype 取自给定清单且不重复），不要任何其他内容。',
    ]);
    return parseTarotJson(retryRaw);
  }
}
