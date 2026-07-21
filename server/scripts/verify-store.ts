/**
 * Task 2 verification: full DAO chain + plan-mandated assertions.
 * Run from server/:  npx tsx scripts/verify-store.ts
 *
 * Covers:
 *  - full CRUD chain (diary/message/card/daily prompt)
 *  - replaceLastAssistant on [u1,a1,u2,a2,u3]: a2 survives, new reply lands after u3
 *  - replaceLastAssistant on trailing assistant: it is replaced, not duplicated
 *  - same-millisecond insert pairs keep stable order (created_at, rowid)
 *  - lazy cleanup: stale open diary with messages → finished; empty stale → deleted
 *  - process-restart persistence (child process re-opens the DB and asserts)
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_PATH =
  process.env.ECHODIARY_DB_PATH ?? path.resolve(__dirname, '../../data/verify-store.tmp.db');

const persistCheckIndex = process.argv.indexOf('--persist-check');

if (persistCheckIndex === -1) {
  // Fresh scratch DB for the main run.
  for (const suffix of ['', '-wal', '-shm']) {
    fs.rmSync(`${DB_PATH}${suffix}`, { force: true });
  }
}
process.env.ECHODIARY_DB_PATH = DB_PATH;

// Import AFTER the env var is set — store.ts resolves its DB path at import time.
const store = await import('../src/services/store.js');

if (persistCheckIndex !== -1) {
  // ---- child process: restart persistence check ----
  const diaryId = process.argv[persistCheckIndex + 1];
  assert.ok(diaryId, 'usage: --persist-check <diaryId>');
  const diary = store.getDiary(diaryId);
  assert.ok(diary, 'diary must survive process restart');
  const messages = store.getMessages(diaryId);
  assert.equal(messages.length, 6, 'all 6 messages must survive process restart');
  console.log('PERSIST_OK diary + 6 messages readable after restart');
  process.exit(0);
}

// ---- 1. replaceLastAssistant on [u1,a1,u2,a2,u3] (anchor case) ----
const d1 = store.createDiary();
for (const [role, content] of [
  ['user', 'u1'],
  ['assistant', 'a1'],
  ['user', 'u2'],
  ['assistant', 'a2'],
  ['user', 'u3'],
] as const) {
  store.appendMessage(d1.id, role, content);
}
store.replaceLastAssistant(d1.id, 'a3-new');
let msgs = store.getMessages(d1.id);
assert.deepEqual(
  msgs.map((m) => m.content),
  ['u1', 'a1', 'u2', 'a2', 'u3', 'a3-new'],
  'a2 must survive; new reply appended after u3',
);
console.log('OK replaceLastAssistant([u1,a1,u2,a2,u3]) → a2 preserved, a3-new after u3');

// ---- 2. replaceLastAssistant when last message IS an assistant ----
const d2 = store.createDiary();
store.appendMessage(d2.id, 'user', 'u1');
store.appendMessage(d2.id, 'assistant', 'a1');
store.replaceLastAssistant(d2.id, 'a1-regenerated');
msgs = store.getMessages(d2.id);
assert.deepEqual(msgs.map((m) => m.content), ['u1', 'a1-regenerated']);
assert.equal(msgs.filter((m) => m.role === 'assistant').length, 1, 'exactly one assistant');
console.log('OK replaceLastAssistant on trailing assistant → replaced, not duplicated');

// ---- 3. same-millisecond ordering stability ----
const d3 = store.createDiary();
const sameTs = new Date().toISOString();
for (let i = 0; i < 5; i++) {
  store.appendMessage(d3.id, 'user', `u${i}`, sameTs);
  store.appendMessage(d3.id, 'assistant', `a${i}`, sameTs);
}
const ordered = store.getMessages(d3.id).map((m) => m.content);
assert.deepEqual(
  ordered,
  ['u0', 'a0', 'u1', 'a1', 'u2', 'a2', 'u3', 'a3', 'u4', 'a4'],
  'same-millisecond rows must keep insertion order via rowid tiebreak',
);
console.log('OK same-millisecond ordering stable across 10 rows');

// ---- 4. lazy cleanup on listDiaries ----
const staleTs = new Date(Date.now() - 4 * 60 * 1000).toISOString();
const staleWithMsg = store.createDiary(staleTs);
store.appendMessage(staleWithMsg.id, 'user', '四分钟前说的话', staleTs);
const staleEmpty = store.createDiary(staleTs);
const freshOpen = store.createDiary();
const list = store.listDiaries();
const listed = new Map(list.map((d) => [d.id, d]));
assert.equal(listed.get(staleWithMsg.id)?.status, 'finished', 'stale open + messages → finished');
assert.equal(listed.get(staleEmpty.id), undefined, 'stale open + 0 messages → deleted');
assert.equal(store.getDiary(staleEmpty.id), undefined, 'empty stale diary gone from DB');
assert.equal(listed.get(freshOpen.id)?.status, 'open', 'fresh open diary untouched');
assert.equal(
  listed.get(staleWithMsg.id)?.summary,
  '四分钟前说的话',
  'summary = first user message',
);
console.log('OK lazy cleanup: stale+messages → finished; stale+empty → deleted; fresh kept');

// ---- 5. finishDiary idempotent + reopen ----
store.finishDiary(freshOpen.id);
store.finishDiary(freshOpen.id);
assert.equal(store.getDiary(freshOpen.id)?.status, 'finished');
store.reopenDiary(freshOpen.id);
assert.equal(store.getDiary(freshOpen.id)?.status, 'open');
store.finishDiary(freshOpen.id);
console.log('OK finishDiary idempotent; reopenDiary works');

// ---- 6. cards: upsert overwrites the single unpublished card; publish idempotent ----
const c1 = store.upsertCard(d1.id, '标题一', '内容一');
const c2 = store.upsertCard(d1.id, '标题二', '内容二');
assert.equal(c1.id, c2.id, 'second upsert must UPDATE the unpublished card, not INSERT');
assert.equal(c2.title, '标题二');
assert.equal(c2.share_id, null);
const published = store.publishCard(c1.id);
assert.ok(published?.share_id, 'publish assigns share_id');
assert.ok(published?.published_at, 'publish assigns published_at');
const publishedAgain = store.publishCard(c1.id);
assert.equal(publishedAgain?.share_id, published.share_id, 'publish is idempotent');
const byShare = store.getCardByShareId(published.share_id!);
assert.equal(byShare?.id, c1.id);
const c3 = store.upsertCard(d1.id, '标题三', '内容三');
assert.notEqual(c3.id, c1.id, 'after publish, a new unpublished card is a fresh row');
console.log('OK cards: upsert-overwrite, idempotent publish, getCardByShareId, post-publish fresh card');

// ---- 7. daily prompt ----
store.setDailyPrompt('2026-07-21', '今天有什么想说的吗？');
assert.equal(store.getDailyPrompt('2026-07-21'), '今天有什么想说的吗？');
store.setDailyPrompt('2026-07-21', '换一句引子');
assert.equal(store.getDailyPrompt('2026-07-21'), '换一句引子');
assert.equal(store.getDailyPrompt('2026-07-22'), undefined);
console.log('OK daily prompt get/set/overwrite');

// ---- 8. restart persistence (child process) ----
const child = spawnSync(
  'npx',
  ['tsx', fileURLToPath(import.meta.url), '--persist-check', d1.id],
  {
    env: { ...process.env, ECHODIARY_DB_PATH: DB_PATH },
    encoding: 'utf8',
    cwd: path.resolve(__dirname, '..'),
  },
);
if (child.status !== 0) {
  console.error(child.stdout, child.stderr);
  throw new Error('persistence check failed in child process');
}
console.log(child.stdout.trim());

console.log('\nVERIFY_STORE_ALL_OK');
