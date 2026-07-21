/**
 * Backend API client (Task 6).
 *
 * REST wrappers + streamMessage (SSE over POST, parsed manually with
 * fetch + ReadableStream — EventSource is forbidden by ARCHITECTURE §1).
 *
 * SSE frame contract (frames separated by "\n\n"):
 *   event: token  data: {"t":"<delta>"}
 *   event: done   data: {"full":"<complete reply>"}
 *   event: error  data: {"message":"<friendly message>"}
 */

const JSON_HEADERS = { 'Content-Type': 'application/json' } as const;

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  if (!res.ok) {
    let message = `请求失败（${res.status}）`;
    try {
      const body = (await res.json()) as { error?: unknown; message?: unknown };
      if (typeof body.error === 'string') message = body.error;
      else if (typeof body.message === 'string') message = body.message;
    } catch {
      // non-JSON error body: keep the default message
    }
    throw new ApiError(res.status, message);
  }
  return (await res.json()) as T;
}

/* ------------------------------ REST types ------------------------------ */

export type DiaryStatus = 'open' | 'finished';

export interface DiarySummary {
  id: string;
  createdAt: string;
  status: DiaryStatus;
  summary: string;
  /** AC-15 mood spectrum (camelCase per v2 contract); absent/null = not classified yet. */
  moodColor?: string | null;
  moodLabel?: string | null;
}

export interface DiaryMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
}

export interface DiaryDetail {
  id: string;
  status: DiaryStatus;
  createdAt: string;
  messages: DiaryMessage[];
}

export interface Card {
  id: string;
  title: string;
  content: string;
  shareId: string | null;
}

export interface SharedCard {
  title: string;
  content: string;
  publishedAt: string;
}

/* ---------------------------- REST endpoints ---------------------------- */

export async function createDiary(): Promise<{ id: string }> {
  return request<{ id: string }>('/api/diaries', { method: 'POST' });
}

export async function listDiaries(): Promise<DiarySummary[]> {
  const data = await request<{ diaries: DiarySummary[] }>('/api/diaries');
  return data.diaries;
}

export async function getDiary(id: string): Promise<DiaryDetail> {
  return request<DiaryDetail>(`/api/diaries/${encodeURIComponent(id)}`);
}

export async function finishDiary(id: string): Promise<void> {
  await request<{ ok: true }>(
    `/api/diaries/${encodeURIComponent(id)}/finish`,
    { method: 'POST' },
  );
}

export async function generateCard(diaryId: string): Promise<Card> {
  const data = await request<{ card: Card }>(
    `/api/diaries/${encodeURIComponent(diaryId)}/card`,
    { method: 'POST' },
  );
  return data.card;
}

export async function publishCard(cardId: string): Promise<{ shareId: string }> {
  return request<{ shareId: string }>(
    `/api/cards/${encodeURIComponent(cardId)}/publish`,
    { method: 'POST' },
  );
}

/** Throws ApiError with status 404 when the share id does not exist. */
export async function getSharedCard(shareId: string): Promise<SharedCard> {
  return request<SharedCard>(`/api/share/${encodeURIComponent(shareId)}`);
}

export async function getDailyPrompt(): Promise<string> {
  const data = await request<{ prompt: string }>('/api/daily-prompt');
  return data.prompt;
}

/* ------------------------------ v2 endpoints ----------------------------- */

/** AC-14 weekly echo letter. */
export interface WeeklyEcho {
  content: string;
  weekStart: string;
  diaryCount: number;
}

/**
 * Fetch this week's cached letter (AC-14).
 * Throws ApiError(404) when no letter has been generated this week.
 */
export async function getWeeklyEcho(): Promise<WeeklyEcho> {
  const data = await request<{ letter: WeeklyEcho }>('/api/weekly-echo');
  return data.letter;
}

/**
 * Generate (or regenerate) this week's letter (AC-14).
 * Throws ApiError(409) when the past 7 days hold no finished diaries.
 */
export async function generateWeeklyEcho(): Promise<WeeklyEcho> {
  const data = await request<{ letter: WeeklyEcho }>('/api/weekly-echo', {
    method: 'POST',
  });
  return data.letter;
}

/** AC-15 today's mood. */
export interface MoodToday {
  color: string;
  label: string;
}

/**
 * Today's mood color/label for the orb idle tint (AC-15).
 * Throws ApiError(404) when no mood exists for today yet.
 */
export async function getMoodToday(): Promise<MoodToday> {
  return request<MoodToday>('/api/mood-today');
}

/** AC-16 listening personas + AC-18 free-form custom persona. */
export type Persona = 'friend' | 'roast' | 'quiet' | 'custom';

export const PERSONA_LABEL: Record<Persona, string> = {
  friend: '老友',
  roast: '损友',
  quiet: '树洞',
  custom: '自定义',
};

/** AC-18: max length of the natural-language persona description. */
export const PERSONA_DESC_MAX = 300;

/** Server rejection code for a persona description it will not run (AC-18). */
export const INVALID_PERSONA_DESCRIPTION = 'invalid_persona_description';

/** Friendly copy shown when the server refuses a custom description. */
export const INVALID_PERSONA_DESCRIPTION_HINT =
  '这段人格描述没被接受，换个说法试试（先用老友陪你说）';

/**
 * True when a stream failure is the server refusing this custom persona.
 *
 * The contract code is `invalid_persona_description`; the second branch also
 * catches a server that has not shipped custom-persona support yet (it answers
 * 400 `invalid_persona` to the unknown enum value) so the device degrades
 * gracefully instead of dead-ending on an opaque error.
 */
export function isInvalidPersonaDescription(
  failure: StreamFailure,
  persona?: Persona,
): boolean {
  if (failure.status !== 400) return false;
  if (failure.message.includes(INVALID_PERSONA_DESCRIPTION)) return true;
  return persona === 'custom' && failure.message.includes('persona');
}

/* ------------------------- SSE streaming (chat) -------------------------- */

/**
 * Error phase contract (plan Task 6 / consumed by Task 9 retry routing):
 * - 'connect': fetch rejected or non-2xx response — the user message did NOT
 *   reach the server; retry should re-send POST /messages with the draft.
 * - 'stream': SSE established but an `event: error` frame arrived or the
 *   stream broke — the user message IS stored; retry should POST /retry.
 */
export type StreamErrorPhase = 'connect' | 'stream';

export interface StreamFailure {
  phase: StreamErrorPhase;
  message: string;
  /** HTTP status, present only for connect-phase non-2xx responses (e.g. 404 rebuild path). */
  status?: number;
}

export interface StreamMessageOptions {
  /** true → POST /api/diaries/:id/retry (no user message appended). */
  retry?: boolean;
  /** AC-16 listening persona, forwarded on both /messages and /retry bodies. */
  persona?: Persona;
  /**
   * AC-18: natural-language persona description, sent alongside
   * `persona: 'custom'`. Rejected descriptions come back as a connect-phase
   * 400 with `error: 'invalid_persona_description'`.
   */
  personaDescription?: string;
  signal?: AbortSignal;
  onToken: (delta: string) => void;
  onDone: (full: string) => void;
  onError: (failure: StreamFailure) => void;
}

/**
 * Stream an AI reply. Never rejects: all failures are reported via onError.
 * Exactly one of onDone/onError terminates a call.
 */
export async function streamMessage(
  diaryId: string,
  content: string | undefined,
  options: StreamMessageOptions,
): Promise<void> {
  const {
    retry = false,
    persona,
    personaDescription,
    signal,
    onToken,
    onDone,
    onError,
  } = options;
  const url = retry
    ? `/api/diaries/${encodeURIComponent(diaryId)}/retry`
    : `/api/diaries/${encodeURIComponent(diaryId)}/messages`;

  // AC-16/AC-18: persona (+ its description when custom) rides along on both
  // first-send and retry bodies. The description is omitted for the three
  // preset personas so the server never has to ignore a stale field.
  const body: Record<string, unknown> = { persona };
  if (!retry) body.content = content;
  if (persona === 'custom' && personaDescription && personaDescription.trim() !== '') {
    body.personaDescription = personaDescription.trim();
  }

  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify(body),
      signal,
    });
  } catch (err) {
    onError({
      phase: 'connect',
      message: err instanceof Error && err.name !== 'TypeError'
        ? err.message
        : '连不上服务，请检查后重试',
    });
    return;
  }

  if (!res.ok || !res.body) {
    let message = `请求失败（${res.status}）`;
    try {
      const body = (await res.json()) as { error?: unknown; message?: unknown };
      if (typeof body.error === 'string') message = body.error;
      else if (typeof body.message === 'string') message = body.message;
    } catch {
      // keep default message
    }
    onError({ phase: 'connect', message, status: res.status });
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let settled = false;

  const settleStreamError = (message: string) => {
    if (settled) return;
    settled = true;
    onError({ phase: 'stream', message });
  };

  /** Parse one SSE frame; returns true when the frame terminates the stream. */
  const handleFrame = (frame: string): boolean => {
    let eventName = 'message';
    const dataLines: string[] = [];
    for (const rawLine of frame.split('\n')) {
      const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
      if (line.startsWith('event:')) {
        eventName = line.slice('event:'.length).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice('data:'.length).trimStart());
      }
    }
    if (dataLines.length === 0) return false;

    let data: unknown;
    try {
      data = JSON.parse(dataLines.join('\n'));
    } catch {
      return false; // ignore unparseable frames (e.g. comments/keep-alive)
    }

    if (eventName === 'token') {
      const t = (data as { t?: unknown }).t;
      if (typeof t === 'string' && !settled) onToken(t);
      return false;
    }
    if (eventName === 'done') {
      const full = (data as { full?: unknown }).full;
      if (!settled) {
        settled = true;
        onDone(typeof full === 'string' ? full : '');
      }
      return true;
    }
    if (eventName === 'error') {
      const message = (data as { message?: unknown }).message;
      settleStreamError(
        typeof message === 'string' ? message : 'AI 回应出了点问题',
      );
      return true;
    }
    return false;
  };

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let sep = buffer.indexOf('\n\n');
      while (sep !== -1) {
        const frame = buffer.slice(0, sep);
        buffer = buffer.slice(sep + 2);
        if (handleFrame(frame)) {
          try {
            await reader.cancel();
          } catch {
            // stream already closed
          }
          return;
        }
        sep = buffer.indexOf('\n\n');
      }
    }
    buffer += decoder.decode();
    if (buffer.trim() !== '') handleFrame(buffer);
    if (!settled) settleStreamError('连接中断，回应没有收完');
  } catch (err) {
    settleStreamError(
      err instanceof Error && err.name === 'AbortError'
        ? '请求已取消'
        : '连接中断，回应没有收完',
    );
  }
}
