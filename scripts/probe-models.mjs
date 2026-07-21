#!/usr/bin/env node
/**
 * Relay probe (plan Task 13 前置): reads .env at the repo root, GETs {BASE_URL}/v1/models,
 * prints the model list and flags likely STT models.
 * A 401/403 means the relay token is invalid — expected until credentials are fixed;
 * the script reports it and exits 0 (not a failure).
 *
 * Usage: node scripts/probe-models.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envPath = path.join(root, '.env');
const env = {};
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (m) env[m[1]] = m[2] ?? '';
  }
}

const base = process.env.OPENAI_BASE_URL ?? process.env.BASEURL ?? env.OPENAI_BASE_URL ?? env.BASEURL ?? '';
const key = process.env.OPENAI_API_KEY ?? process.env.APIKEY ?? env.OPENAI_API_KEY ?? env.APIKEY ?? '';

if (!base) {
  console.error('no BASE_URL found (.env: OPENAI_BASE_URL or BASEURL)');
  process.exit(1);
}

const url = `${base.replace(/\/+$/, '').replace(/\/v1$/, '')}/v1/models`;
console.log(`GET ${url}`);

let res;
try {
  res = await fetch(url, { headers: { Authorization: `Bearer ${key}` } });
} catch (err) {
  console.error(`network error: ${err?.message ?? err}`);
  process.exit(1);
}

console.log(`HTTP ${res.status} ${res.statusText}`);
const text = await res.text();

if (!res.ok) {
  console.log(`body: ${text.slice(0, 500)}`);
  if (res.status === 401 || res.status === 403) {
    console.log('\nnote: 401/403 = relay credentials invalid — expected until the token is fixed. Not a script failure.');
  }
  process.exit(0);
}

let models = [];
try {
  const parsed = JSON.parse(text);
  models = (parsed.data ?? parsed.models ?? []).map((m) => m.id ?? m.name ?? String(m));
} catch {
  console.log(`unparseable body: ${text.slice(0, 500)}`);
  process.exit(0);
}

models.sort();
console.log(`\n${models.length} models:`);
for (const id of models) console.log(`  ${id}`);

const sttRe = /whisper|asr|transcri|speech|stt|paraformer|sensevoice|funasr/i;
const sttCandidates = models.filter((id) => sttRe.test(id));
console.log(`\nlikely STT models (${sttCandidates.length}):`);
for (const id of sttCandidates) console.log(`  ${id}`);
if (sttCandidates.length === 0) console.log('  (none — text-input fallback remains the final AC-2 answer)');
