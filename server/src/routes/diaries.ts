import { Router, type Response } from 'express';
import * as store from '../services/store.js';
import { LlmTimeoutError, respond, type ChatMessage, type Persona } from '../services/llm.js';
import { sanitizePersonaDescription } from '../prompts.js';
import { classifyMoodFireAndForget } from '../services/mood.js';

export const diariesRouter = Router();

// ---------- persona (v2 AC-16 / v3 AC-18) ----------

const PERSONAS: readonly Persona[] = ['friend', 'roast', 'quiet', 'custom'];

/**
 * Optional `persona` body field; absent/undefined → 'friend' (pre-v2 behavior, so old
 * request bodies keep working). Returns null for unknown values (route answers 400).
 */
function parsePersona(body: unknown): Persona | null {
  const raw = (body as { persona?: unknown } | undefined)?.persona;
  if (raw === undefined || raw === null) return 'friend';
  return typeof raw === 'string' && (PERSONAS as readonly string[]).includes(raw)
    ? (raw as Persona)
    : null;
}

/**
 * Resolve the listening persona and, for 'custom' (AC-18), its natural-language
 * description. The description is sanitized (injection-hijack patterns rejected);
 * a bad one yields `invalid_persona_description` so the client degrades to 老友.
 */
function resolvePersona(
  body: unknown,
): { persona: Persona; description?: string } | { error: string } {
  const persona = parsePersona(body);
  if (!persona) return { error: 'invalid_persona' };
  if (persona !== 'custom') return { persona };
  const raw = (body as { personaDescription?: unknown } | undefined)?.personaDescription;
  const description = typeof raw === 'string' ? sanitizePersonaDescription(raw) : null;
  if (!description) return { error: 'invalid_persona_description' };
  return { persona, description };
}

// ---------- SSE helpers (frame contract shared with the client agent — do not change) ----------
// event: token\ndata: {"t":"<delta>"}\n\n
// event: done\ndata: {"full":"<complete reply>"}\n\n
// event: error\ndata: {"message":"<friendly zh message>"}\n\n

function startSse(res: Response): void {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();
}

function sseSend(res: Response, event: 'token' | 'done' | 'error', data: unknown): void {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

/**
 * Runs the LLM stream and forwards it as SSE. The assistant message is persisted only
 * after the stream completes; on any failure an `error` frame is sent and nothing is saved.
 */
async function streamReply(
  res: Response,
  diaryId: string,
  history: ChatMessage[],
  persist: 'append' | 'replace',
  persona: Persona,
  customDescription?: string,
): Promise<void> {
  startSse(res);
  let full = '';
  try {
    for await (const token of respond(history, persona, customDescription)) {
      full += token;
      sseSend(res, 'token', { t: token });
    }
    if (persist === 'append') store.appendMessage(diaryId, 'assistant', full);
    else store.replaceLastAssistant(diaryId, full);
    sseSend(res, 'done', { full });
  } catch (err) {
    console.error('[diaries] stream failed:', err);
    const message =
      err instanceof LlmTimeoutError
        ? '它想得有点久，超时了。点一下重试，再听听看。'
        : '刚才的回应中断了。点一下重试，重新生成一次。';
    sseSend(res, 'error', { message });
  } finally {
    res.end();
  }
}

// ---------- routes ----------

diariesRouter.post('/diaries', (_req, res) => {
  const diary = store.createDiary();
  res.json({ id: diary.id });
});

diariesRouter.get('/diaries', (_req, res) => {
  const diaries = store.listDiaries().map((d) => ({
    id: d.id,
    createdAt: d.created_at,
    status: d.status,
    summary: d.summary,
    // v2 AC-15: null until async classification lands (or if it failed)
    moodColor: d.mood_color,
    moodLabel: d.mood_label,
  }));
  res.json({ diaries });
});

diariesRouter.get('/diaries/:id', (req, res) => {
  const diary = store.getDiary(req.params.id);
  if (!diary) {
    res.status(404).json({ error: 'not_found' });
    return;
  }
  const messages = store.getMessages(diary.id).map((m) => ({
    id: m.id,
    role: m.role,
    content: m.content,
    createdAt: m.created_at,
  }));
  res.json({ id: diary.id, status: diary.status, createdAt: diary.created_at, messages });
});

diariesRouter.post('/diaries/:id/messages', async (req, res) => {
  const diary = store.getDiary(req.params.id);
  if (!diary) {
    res.status(404).json({ error: 'not_found' });
    return;
  }
  const body = req.body as { content?: unknown } | undefined;
  const content = typeof body?.content === 'string' ? body.content.trim() : '';
  if (!content) {
    res.status(400).json({ error: 'invalid_content' });
    return;
  }
  const resolved = resolvePersona(body);
  if ('error' in resolved) {
    res.status(400).json({ error: resolved.error });
    return;
  }
  const { persona, description } = resolved;

  // Continue-writing semantics: a finished diary is reopened; the idle-cleanup will
  // close it again later.
  if (diary.status === 'finished') store.reopenDiary(diary.id);

  // Idempotent dedup: if content equals the diary's last user message and no assistant
  // follows it (i.e. the ordered last message is that user message), do not re-insert.
  // Seals the "persisted, then crashed before SSE headers → client resends" race.
  const existing = store.getMessages(diary.id);
  const last = existing[existing.length - 1];
  const isDuplicate = last !== undefined && last.role === 'user' && last.content === content;
  if (!isDuplicate) store.appendMessage(diary.id, 'user', content);

  const history: ChatMessage[] = store
    .getMessages(diary.id)
    .map((m) => ({ role: m.role, content: m.content }));
  await streamReply(res, diary.id, history, 'append', persona, description);
});

diariesRouter.post('/diaries/:id/retry', async (req, res) => {
  const diary = store.getDiary(req.params.id);
  if (!diary) {
    res.status(404).json({ error: 'not_found' });
    return;
  }
  const resolved = resolvePersona(req.body);
  if ('error' in resolved) {
    res.status(400).json({ error: resolved.error });
    return;
  }
  const { persona, description } = resolved;
  const messages = store.getMessages(diary.id);
  if (messages.length === 0) {
    res.status(400).json({ error: 'empty_diary' });
    return;
  }
  // Regenerate the last assistant turn: feed all persisted messages, excluding the
  // trailing assistant reply being regenerated (if it survived last time).
  const lastMessage = messages[messages.length - 1];
  const base = lastMessage && lastMessage.role === 'assistant' ? messages.slice(0, -1) : messages;
  const history: ChatMessage[] = base.map((m) => ({ role: m.role, content: m.content }));
  await streamReply(res, diary.id, history, 'replace', persona, description);
});

diariesRouter.post('/diaries/:id/finish', (req, res) => {
  const diary = store.getDiary(req.params.id);
  if (!diary) {
    res.status(404).json({ error: 'not_found' });
    return;
  }
  store.finishDiary(diary.id); // idempotent: already-finished → still 200
  res.json({ ok: true });
  // v2 AC-15: mood classification is fire-and-forget — never blocks or fails the finish.
  classifyMoodFireAndForget(diary.id);
});
