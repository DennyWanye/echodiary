/**
 * TC-C0 provider contract gate: call the three production llm.ts functions
 * against the real relay once each. Run: npx tsx scripts/verify-llm-real.ts
 */
import { respond, anonymize, dailyPrompt } from '../src/services/llm.js';
import { env } from '../src/env.js';

if (env.LLM_MOCK) {
  console.error('FATAL: LLM_MOCK is set — this gate must run against the real provider.');
  process.exit(1);
}
console.log(`model=${env.LLM_MODEL} base=${env.OPENAI_BASE_URL}`);

// 1) respond: streaming, first token < 15s, inter-token stall watch
const t0 = Date.now();
let first = -1;
let last = t0;
let maxGap = 0;
let full = '';
for await (const delta of respond([
  { role: 'user', content: '今天上了一天班，开了三个会，中午外卖还送错了，晚上到家就想躺着。' },
])) {
  const now = Date.now();
  if (first < 0) first = now - t0;
  else maxGap = Math.max(maxGap, now - last);
  last = now;
  full += delta;
}
console.log(`respond: first_token=${first}ms max_gap=${maxGap}ms len=${full.length}`);
console.log(`respond text: ${full}`);
if (first < 0 || first > 15000) throw new Error('first token gate failed');
if (maxGap > 5000) console.warn(`WARN: token stall ${maxGap}ms > 5s`);

// 2) anonymize: real output must survive the production parser
const card = await anonymize(
  '今天和张伟吵了一架，就因为字节那边的项目，回龙观的房子还没着落，烦死了。',
);
console.log(`anonymize: title=${JSON.stringify(card.title)} content=${JSON.stringify(card.content)}`);
if (!card.title || !card.content) throw new Error('anonymize empty field');

// 3) dailyPrompt: non-empty, reasonably short
const p = await dailyPrompt();
console.log(`dailyPrompt: ${JSON.stringify(p)} (len=${p.length})`);
if (!p || p.length > 40) throw new Error('dailyPrompt gate failed');

console.log('VERIFY_LLM_REAL_ALL_OK');
