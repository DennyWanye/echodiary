import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { nanoid } from 'nanoid';

// ---------- types ----------

export type DiaryStatus = 'open' | 'finished';
export type MessageRole = 'user' | 'assistant';

export interface Diary {
  id: string;
  status: DiaryStatus;
  created_at: string;
  // v2 AC-15 mood spectrum — null until async classification lands (or if it failed).
  mood_color: string | null;
  mood_label: string | null;
}

export interface WeeklyEcho {
  week_start: string; // Monday of the week, local YYYY-MM-DD
  content: string;
  diary_count: number;
  created_at: string;
}

export interface Message {
  id: string;
  diary_id: string;
  role: MessageRole;
  content: string;
  created_at: string;
}

export interface Card {
  id: string;
  diary_id: string;
  title: string;
  content: string;
  share_id: string | null;
  published_at: string | null;
  created_at: string;
}

export interface DiaryListItem {
  id: string;
  status: DiaryStatus;
  created_at: string;
  summary: string;
  mood_color: string | null;
  mood_label: string | null;
}

// ---------- db bootstrap ----------

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// server/src/services -> project root/data/echodiary.db; overridable for verification scripts.
const dbPath =
  process.env.ECHODIARY_DB_PATH ?? path.resolve(__dirname, '../../../data/echodiary.db');
fs.mkdirSync(path.dirname(dbPath), { recursive: true });

const db = new Database(dbPath);
db.pragma('journal_mode = WAL');

db.exec(`
CREATE TABLE IF NOT EXISTS diaries (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('open','finished')),
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  diary_id TEXT NOT NULL REFERENCES diaries(id),
  role TEXT NOT NULL CHECK (role IN ('user','assistant')),
  content TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS cards (
  id TEXT PRIMARY KEY,
  diary_id TEXT NOT NULL REFERENCES diaries(id),
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  share_id TEXT UNIQUE,
  published_at TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS daily_prompts (
  date TEXT PRIMARY KEY,
  content TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS weekly_echoes (
  week_start TEXT PRIMARY KEY,
  content TEXT NOT NULL,
  diary_count INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS tarot_readings (
  drawn_date TEXT PRIMARY KEY,
  payload TEXT NOT NULL,
  diary_count INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
`);

// v2 AC-15 startup migration: add mood columns to pre-v2 databases; ignore "already exists".
for (const column of ['mood_color', 'mood_label']) {
  try {
    db.exec(`ALTER TABLE diaries ADD COLUMN ${column} TEXT`);
  } catch {
    // duplicate column name — already migrated
  }
}

// created_at is an ISO string with millisecond precision; reads always ORDER BY created_at, rowid
// so same-millisecond user/assistant pairs keep insertion order.
const now = () => new Date().toISOString();

const OPEN_DIARY_IDLE_MS = 3 * 60 * 1000;

// ---------- diaries ----------

export function createDiary(createdAt: string = now()): Diary {
  const diary: Diary = {
    id: nanoid(),
    status: 'open',
    created_at: createdAt,
    mood_color: null,
    mood_label: null,
  };
  db.prepare('INSERT INTO diaries (id, status, created_at) VALUES (?, ?, ?)').run(
    diary.id,
    diary.status,
    diary.created_at,
  );
  return diary;
}

export function getDiary(id: string): Diary | undefined {
  return db.prepare('SELECT * FROM diaries WHERE id = ?').get(id) as Diary | undefined;
}

export function finishDiary(id: string): void {
  // Idempotent: finishing an already-finished diary is a no-op.
  db.prepare("UPDATE diaries SET status = 'finished' WHERE id = ?").run(id);
}

export function reopenDiary(id: string): void {
  db.prepare("UPDATE diaries SET status = 'open' WHERE id = ?").run(id);
}

/**
 * v2 AC-15: diaries finished by the lazy cleanup (not via POST /finish) must also get
 * mood classification. store.ts cannot import the LLM layer (layering), so the finish
 * side effect is injected at startup (index.ts) as a fire-and-forget listener.
 */
let lazyFinishListener: ((diaryId: string) => void) | null = null;
export function setLazyFinishListener(listener: (diaryId: string) => void): void {
  lazyFinishListener = listener;
}

/**
 * Lazy cleanup (runs before listing): open diaries whose last activity (last message time,
 * or created_at when empty) is older than 3 minutes are finished (if they have messages)
 * or deleted (if empty). Keeps leaked sessions out of the list.
 */
function cleanupStaleOpenDiaries(): void {
  const cutoff = new Date(Date.now() - OPEN_DIARY_IDLE_MS).toISOString();
  const stale = db
    .prepare(
      `SELECT d.id AS id,
              COALESCE(MAX(m.created_at), d.created_at) AS last_at,
              COUNT(m.id) AS message_count
       FROM diaries d
       LEFT JOIN messages m ON m.diary_id = d.id
       WHERE d.status = 'open'
       GROUP BY d.id
       HAVING last_at < ?`,
    )
    .all(cutoff) as Array<{ id: string; last_at: string; message_count: number }>;

  const finish = db.prepare("UPDATE diaries SET status = 'finished' WHERE id = ?");
  const remove = db.prepare('DELETE FROM diaries WHERE id = ?');
  const finishedIds: string[] = [];
  const tx = db.transaction(() => {
    for (const row of stale) {
      if (row.message_count > 0) {
        finish.run(row.id);
        finishedIds.push(row.id);
      } else remove.run(row.id);
    }
  });
  tx();
  // Fire the side effect outside the transaction; listener is fire-and-forget by contract.
  if (lazyFinishListener) for (const id of finishedIds) lazyFinishListener(id);
}

export function listDiaries(): DiaryListItem[] {
  cleanupStaleOpenDiaries();
  const diaries = db
    .prepare('SELECT * FROM diaries ORDER BY created_at DESC, rowid DESC')
    .all() as Diary[];
  const firstUserStmt = db.prepare(
    "SELECT content FROM messages WHERE diary_id = ? AND role = 'user' ORDER BY created_at, rowid LIMIT 1",
  );
  return diaries.map((d) => {
    const first = firstUserStmt.get(d.id) as { content: string } | undefined;
    const summary = first ? Array.from(first.content).slice(0, 40).join('') : '';
    return {
      id: d.id,
      status: d.status,
      created_at: d.created_at,
      summary,
      mood_color: d.mood_color ?? null,
      mood_label: d.mood_label ?? null,
    };
  });
}

// ---------- v2 AC-15: mood spectrum ----------

export function setDiaryMood(id: string, color: string, label: string): void {
  db.prepare('UPDATE diaries SET mood_color = ?, mood_label = ? WHERE id = ?').run(
    color,
    label,
    id,
  );
}

/** Latest diary created at/after `sinceIso` that has a mood — powers GET /api/mood-today. */
export function getLatestMoodSince(
  sinceIso: string,
): { mood_color: string; mood_label: string } | undefined {
  return db
    .prepare(
      `SELECT mood_color, mood_label FROM diaries
       WHERE created_at >= ? AND mood_color IS NOT NULL AND mood_label IS NOT NULL
       ORDER BY created_at DESC, rowid DESC LIMIT 1`,
    )
    .get(sinceIso) as { mood_color: string; mood_label: string } | undefined;
}

// ---------- v2 AC-14: weekly echoes ----------

/**
 * Finished diaries created at/after `sinceIso`, oldest first (letter reads chronologically).
 * Runs the lazy cleanup first so idle-leaked sessions count as finished here too.
 */
export function listFinishedDiariesSince(sinceIso: string): Diary[] {
  cleanupStaleOpenDiaries();
  return db
    .prepare(
      `SELECT * FROM diaries WHERE status = 'finished' AND created_at >= ?
       ORDER BY created_at, rowid`,
    )
    .all(sinceIso) as Diary[];
}

export function getWeeklyEcho(weekStart: string): WeeklyEcho | undefined {
  return db.prepare('SELECT * FROM weekly_echoes WHERE week_start = ?').get(weekStart) as
    | WeeklyEcho
    | undefined;
}

/** UPSERT on week_start: regenerating the same week overwrites the single row. */
export function upsertWeeklyEcho(weekStart: string, content: string, diaryCount: number): WeeklyEcho {
  db.prepare(
    `INSERT INTO weekly_echoes (week_start, content, diary_count, created_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(week_start) DO UPDATE SET
       content = excluded.content,
       diary_count = excluded.diary_count,
       created_at = excluded.created_at`,
  ).run(weekStart, content, diaryCount, now());
  return getWeeklyEcho(weekStart) as WeeklyEcho;
}

// ---------- tarot portrait (v3 AC-19) ----------

export interface TarotRow {
  drawn_date: string;
  payload: string;
  diary_count: number;
  created_at: string;
}

/** All finished diaries (newest last), for the tarot digest. */
export function listAllFinishedDiaries(): Diary[] {
  cleanupStaleOpenDiaries();
  return db
    .prepare(`SELECT * FROM diaries WHERE status = 'finished' ORDER BY created_at, rowid`)
    .all() as Diary[];
}

export function getTarotReading(drawnDate: string): TarotRow | undefined {
  return db.prepare('SELECT * FROM tarot_readings WHERE drawn_date = ?').get(drawnDate) as
    | TarotRow
    | undefined;
}

/** UPSERT on drawn_date: re-drawing the same day overwrites the single row. */
export function upsertTarotReading(drawnDate: string, payload: string, diaryCount: number): TarotRow {
  db.prepare(
    `INSERT INTO tarot_readings (drawn_date, payload, diary_count, created_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(drawn_date) DO UPDATE SET
       payload = excluded.payload,
       diary_count = excluded.diary_count,
       created_at = excluded.created_at`,
  ).run(drawnDate, payload, diaryCount, now());
  return getTarotReading(drawnDate) as TarotRow;
}

// ---------- messages ----------

export function appendMessage(
  diaryId: string,
  role: MessageRole,
  content: string,
  createdAt: string = now(),
): Message {
  const message: Message = {
    id: nanoid(),
    diary_id: diaryId,
    role,
    content,
    created_at: createdAt,
  };
  db.prepare(
    'INSERT INTO messages (id, diary_id, role, content, created_at) VALUES (?, ?, ?, ?, ?)',
  ).run(message.id, message.diary_id, message.role, message.content, message.created_at);
  return message;
}

export function getMessages(diaryId: string): Message[] {
  return db
    .prepare('SELECT * FROM messages WHERE diary_id = ? ORDER BY created_at, rowid')
    .all(diaryId) as Message[];
}

/**
 * Retry semantics: only when the diary's ordered last message is an assistant message,
 * delete it and insert the new response; if the last message is a user message (previous
 * response never persisted), purely append — never touch earlier history.
 * Anchor: on [u1,a1,u2,a2,u3], a2 must survive and the new reply lands after u3.
 */
export function replaceLastAssistant(diaryId: string, content: string): Message {
  const tx = db.transaction((): Message => {
    const messages = getMessages(diaryId);
    const last = messages[messages.length - 1];
    if (last && last.role === 'assistant') {
      db.prepare('DELETE FROM messages WHERE id = ?').run(last.id);
    }
    return appendMessage(diaryId, 'assistant', content);
  });
  return tx();
}

// ---------- cards ----------

export function getCard(id: string): Card | undefined {
  return db.prepare('SELECT * FROM cards WHERE id = ?').get(id) as Card | undefined;
}

/**
 * One unpublished card per diary (application-level uniqueness): if an unpublished card
 * (share_id IS NULL) exists for the diary, UPDATE it in place; otherwise INSERT.
 */
export function upsertCard(diaryId: string, title: string, content: string): Card {
  const tx = db.transaction((): Card => {
    const existing = db
      .prepare('SELECT * FROM cards WHERE diary_id = ? AND share_id IS NULL')
      .get(diaryId) as Card | undefined;
    if (existing) {
      db.prepare('UPDATE cards SET title = ?, content = ?, created_at = ? WHERE id = ?').run(
        title,
        content,
        now(),
        existing.id,
      );
      return getCard(existing.id) as Card;
    }
    const card: Card = {
      id: nanoid(),
      diary_id: diaryId,
      title,
      content,
      share_id: null,
      published_at: null,
      created_at: now(),
    };
    db.prepare(
      'INSERT INTO cards (id, diary_id, title, content, share_id, published_at, created_at) VALUES (?, ?, ?, ?, NULL, NULL, ?)',
    ).run(card.id, card.diary_id, card.title, card.content, card.created_at);
    return card;
  });
  return tx();
}

/** Idempotent publish: already-published cards return their existing share_id. */
export function publishCard(id: string): Card | undefined {
  const tx = db.transaction((): Card | undefined => {
    const card = getCard(id);
    if (!card) return undefined;
    if (card.share_id) return card;
    const shareId = nanoid(10);
    db.prepare('UPDATE cards SET share_id = ?, published_at = ? WHERE id = ?').run(
      shareId,
      now(),
      id,
    );
    return getCard(id);
  });
  return tx();
}

export function getCardByShareId(shareId: string): Card | undefined {
  return db.prepare('SELECT * FROM cards WHERE share_id = ?').get(shareId) as Card | undefined;
}

// ---------- daily prompts ----------

export function getDailyPrompt(date: string): string | undefined {
  const row = db.prepare('SELECT content FROM daily_prompts WHERE date = ?').get(date) as
    | { content: string }
    | undefined;
  return row?.content;
}

export function setDailyPrompt(date: string, content: string): void {
  db.prepare(
    'INSERT INTO daily_prompts (date, content) VALUES (?, ?) ON CONFLICT(date) DO UPDATE SET content = excluded.content',
  ).run(date, content);
}
