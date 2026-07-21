import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Minimal .env loader (project root), no dotenv dependency.
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const envPath = path.resolve(__dirname, '../../.env');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (m && m[1] && process.env[m[1]] === undefined) process.env[m[1]] = m[2] ?? '';
  }
}

// Accept both the plan's names (OPENAI_*) and the user's .env names (BASEURL/APIKEY).
const LLM_MOCK = process.env.LLM_MOCK ?? '';
const OPENAI_BASE_URL = process.env.OPENAI_BASE_URL ?? process.env.BASEURL ?? '';
const OPENAI_API_KEY = process.env.OPENAI_API_KEY ?? process.env.APIKEY ?? '';
const LLM_MODEL = process.env.LLM_MODEL ?? '';
const PORT = Number(process.env.PORT ?? 3001);

if (!LLM_MOCK && (!OPENAI_BASE_URL || !OPENAI_API_KEY)) {
  console.warn('[env] OPENAI_BASE_URL/OPENAI_API_KEY missing and LLM_MOCK is off — LLM calls will fail. Set LLM_MOCK=1 for stub mode.');
}

export const env = { LLM_MOCK, OPENAI_BASE_URL, OPENAI_API_KEY, LLM_MODEL, PORT };
