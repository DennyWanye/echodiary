#!/usr/bin/env bash
# Task 4/5 verification: full REST + SSE contract under LLM_MOCK, plus fault injection.
# Run from anywhere:  bash server/scripts/verify-api.sh
set -euo pipefail

cd "$(dirname "$0")/.."   # server/
PORT=3299
BASE="http://localhost:$PORT/api"
DB="$(cd .. && pwd)/data/verify-api.tmp.db"
LOG="$(cd .. && pwd)/data/verify-api.log"
SERVER_PID=""

rm -f "$DB" "$DB-wal" "$DB-shm" "$LOG"

fail() { echo "FAIL: $1" >&2; exit 1; }
assert_eq() { [ "$1" = "$2" ] || fail "$3 (got='$1' want='$2')"; }
json() { node -pe "JSON.parse(require('fs').readFileSync(0,'utf8'))$1"; }

start_server() { # $1 = LLM_MOCK value
  LLM_MOCK="$1" PORT=$PORT ECHODIARY_DB_PATH="$DB" npx tsx src/index.ts >>"$LOG" 2>&1 &
  SERVER_PID=$!
  for _ in $(seq 1 50); do
    curl -sf "$BASE/health" >/dev/null 2>&1 && return 0
    sleep 0.2
  done
  fail "server did not start (mock=$1), see $LOG"
}

stop_server() {
  if [ -n "$SERVER_PID" ]; then
    kill "$SERVER_PID" 2>/dev/null || true
    wait "$SERVER_PID" 2>/dev/null || true
    SERVER_PID=""
  fi
}
trap stop_server EXIT

msg() { echo "== $1"; }

############################################
# Phase A — LLM_MOCK=1 happy paths
############################################
start_server 1
msg "phase A (LLM_MOCK=1) server up on :$PORT"

ID=$(curl -s -X POST "$BASE/diaries" | json .id)
[ -n "$ID" ] || fail "create diary returned no id"
msg "created diary $ID"

# messages → SSE with token frames and a done frame
SSE1=$(curl -sN -X POST -H 'Content-Type: application/json' \
  -d '{"content":"今天上了一天班，开了三个会，中午外卖还送错了。"}' \
  "$BASE/diaries/$ID/messages")
echo "$SSE1" | grep -q '^event: token' || fail "no token frame in messages SSE"
echo "$SSE1" | grep -q '^event: done'  || fail "no done frame in messages SSE"
echo "$SSE1" | grep '^data: {"full"' | head -1 | grep -q '躺平' || fail "done frame missing full text"
msg "messages SSE: token frames + done{full} OK"

DETAIL=$(curl -s "$BASE/diaries/$ID")
assert_eq "$(echo "$DETAIL" | json .messages.length)" "2" "after 1 round: 2 messages"
assert_eq "$(echo "$DETAIL" | json ".messages.filter(m=>m.role==='assistant').length")" "1" "1 assistant"

# retry → assistant still exactly one (replaced, not appended)
curl -sN -X POST "$BASE/diaries/$ID/retry" | grep -q '^event: done' || fail "retry SSE no done"
DETAIL=$(curl -s "$BASE/diaries/$ID")
assert_eq "$(echo "$DETAIL" | json .messages.length)" "2" "after retry: still 2 messages"
assert_eq "$(echo "$DETAIL" | json ".messages.filter(m=>m.role==='assistant').length")" "1" "after retry: exactly 1 assistant"
msg "retry keeps exactly one assistant OK"

# finish idempotent
assert_eq "$(curl -s -X POST "$BASE/diaries/$ID/finish" | json .ok)" "true" "finish #1 ok:true"
assert_eq "$(curl -s -X POST "$BASE/diaries/$ID/finish" | json .ok)" "true" "finish #2 (idempotent) ok:true"
assert_eq "$(curl -s "$BASE/diaries/$ID" | json .status)" "finished" "status finished"
msg "finish idempotent OK"

# messages on finished diary → reopened (continue-writing semantics)
curl -sN -X POST -H 'Content-Type: application/json' -d '{"content":"再补一句。"}' \
  "$BASE/diaries/$ID/messages" | grep -q '^event: done' || fail "message on finished diary failed"
DETAIL=$(curl -s "$BASE/diaries/$ID")
assert_eq "$(echo "$DETAIL" | json .status)" "open" "finished diary reopened by new message"
assert_eq "$(echo "$DETAIL" | json .messages.length)" "4" "4 messages after second round"
msg "finished → reopen on new message OK"

# list shape
LIST=$(curl -s "$BASE/diaries")
assert_eq "$(echo "$LIST" | json ".diaries.some(d=>d.id==='$ID')")" "true" "list contains diary"
assert_eq "$(echo "$LIST" | json ".diaries[0].summary.length <= 40")" "true" "summary truncated to 40 chars"
echo "$LIST" | json '.diaries[0].createdAt' >/dev/null || fail "list item missing createdAt"
msg "list shape {diaries:[{id,createdAt,status,summary}]} OK"

# card: two calls → same unpublished record (upsert), shareId null
CARD1=$(curl -s -X POST "$BASE/diaries/$ID/card")
CARD2=$(curl -s -X POST "$BASE/diaries/$ID/card")
CID1=$(echo "$CARD1" | json .card.id); CID2=$(echo "$CARD2" | json .card.id)
assert_eq "$CID1" "$CID2" "card upsert reuses the unpublished record"
assert_eq "$(echo "$CARD2" | json .card.shareId)" "null" "unpublished card shareId is null"
UNPUB=$(DB="$DB" DIARY="$ID" node -e 'const D=require("better-sqlite3");const db=new D(process.env.DB);console.log(db.prepare("SELECT COUNT(*) AS c FROM cards WHERE diary_id=? AND share_id IS NULL").get(process.env.DIARY).c)')
assert_eq "$UNPUB" "1" "exactly one unpublished card row in DB"
msg "card upsert (2 calls → 1 unpublished row) OK"

# publish idempotent
SHARE1=$(curl -s -X POST "$BASE/cards/$CID1/publish" | json .shareId)
SHARE2=$(curl -s -X POST "$BASE/cards/$CID1/publish" | json .shareId)
assert_eq "$SHARE1" "$SHARE2" "publish idempotent (same shareId)"
[ -n "$SHARE1" ] && [ "$SHARE1" != "null" ] || fail "publish returned empty shareId"
msg "publish idempotent OK (shareId=$SHARE1)"

# share: whitelist fields + 404
KEYS=$(curl -s "$BASE/share/$SHARE1" | node -pe "Object.keys(JSON.parse(require('fs').readFileSync(0,'utf8'))).sort().join(',')")
assert_eq "$KEYS" "content,publishedAt,title" "share response is a strict whitelist"
CODE=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/share/definitely-not-a-share-id")
assert_eq "$CODE" "404" "unknown shareId → 404"
assert_eq "$(curl -s "$BASE/share/definitely-not-a-share-id" | json .error)" "not_found" "404 body {error:not_found}"
msg "share whitelist + 404 OK"

# daily-prompt: second same-day call hits the DB cache (assert via llm call-count log)
P1=$(curl -s "$BASE/daily-prompt" | json .prompt)
P2=$(curl -s "$BASE/daily-prompt" | json .prompt)
assert_eq "$P1" "$P2" "same prompt both calls"
DP_CALLS=$(grep -c '\[llm\] dailyPrompt call' "$LOG" || true)
assert_eq "$DP_CALLS" "1" "dailyPrompt LLM called exactly once (second call cached)"
msg "daily-prompt same-day cache OK"

stop_server
msg "phase A done"

############################################
# Phase B — LLM_MOCK=stream-error (error frame, assistant not persisted, dedup)
############################################
start_server stream-error
ID2=$(curl -s -X POST "$BASE/diaries" | json .id)
SSE_E=$(curl -sN -X POST -H 'Content-Type: application/json' -d '{"content":"讲点心事。"}' \
  "$BASE/diaries/$ID2/messages")
echo "$SSE_E" | grep -q '^event: token' || fail "stream-error: expected 2 tokens before break"
echo "$SSE_E" | grep -q '^event: error' || fail "stream-error: no error frame"
echo "$SSE_E" | grep -q '^event: done' && fail "stream-error: must not emit done"
DETAIL2=$(curl -s "$BASE/diaries/$ID2")
assert_eq "$(echo "$DETAIL2" | json .messages.length)" "1" "assistant NOT persisted on stream error"
msg "stream-error: error frame + assistant not persisted OK"

# idempotent dedup: identical content resent while last message is that user msg → no re-insert
curl -sN -X POST -H 'Content-Type: application/json' -d '{"content":"讲点心事。"}' \
  "$BASE/diaries/$ID2/messages" >/dev/null
DETAIL2=$(curl -s "$BASE/diaries/$ID2")
assert_eq "$(echo "$DETAIL2" | json .messages.length)" "1" "identical resend not re-inserted"
msg "messages idempotent dedup OK"

# retry after failure: pure append path, still no duplicate user rows
curl -sN -X POST "$BASE/diaries/$ID2/retry" | grep -q '^event: error' || fail "retry under stream-error should error"
DETAIL2=$(curl -s "$BASE/diaries/$ID2")
assert_eq "$(echo "$DETAIL2" | json .messages.length)" "1" "retry failure leaves history untouched"
stop_server
msg "phase B done"

############################################
# Phase C — LLM_MOCK=timeout (15s first-token timeout → error frame)
############################################
start_server timeout
ID3=$(curl -s -X POST "$BASE/diaries" | json .id)
T0=$(date +%s)
SSE_T=$(curl -sN --max-time 25 -X POST -H 'Content-Type: application/json' -d '{"content":"在吗。"}' \
  "$BASE/diaries/$ID3/messages")
T1=$(date +%s); ELAPSED=$((T1 - T0))
echo "$SSE_T" | grep -q '^event: error' || fail "timeout: no error frame"
echo "$SSE_T" | grep -q '^event: token' && fail "timeout: must not emit tokens"
[ "$ELAPSED" -ge 14 ] && [ "$ELAPSED" -le 20 ] || fail "timeout fired at ${ELAPSED}s (expected ~15s)"
DETAIL3=$(curl -s "$BASE/diaries/$ID3")
assert_eq "$(echo "$DETAIL3" | json .messages.length)" "1" "assistant not persisted on timeout"
msg "timeout: ~15s first-token timeout → error frame OK (${ELAPSED}s)"
stop_server

rm -f "$DB" "$DB-wal" "$DB-shm"
echo
echo "VERIFY_API_ALL_OK"
