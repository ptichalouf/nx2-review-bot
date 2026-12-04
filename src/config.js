// Configuration, read from the environment. Nothing secret lives in the source tree:
// credentials are loaded at startup.

import { readFileSync } from 'node:fs';

const defaultLlmBase = 'https://omniroute.ac-creation.com/v1';

function readLlmApiKey() {
  const file = process.env.LLM_API_KEY_FILE ?? '/run/secrets/llm_api_key';
  try {
    return readFileSync(file, 'utf8').trim();
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return process.env.LLM_API_KEY ?? '';
  }
}

const int = (name, fallback) => {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? n : fallback;
};

export const DEFAULT_SYSTEM_PROMPT = `You review pull requests for the nx2-flow family of projects (a Nintendo Switch 2 homebrew menu, its desktop companion, and the tooling around them).

You are given a unified diff. Reply with a JSON object and nothing else:
{
  "summary": "two or three sentences on what the change does and whether it looks right",
  "findings": [
    {
      "file": "path/from/the/diff",
      "line": 123,
      "side": "RIGHT",
      "severity": "blocker" | "important" | "nit",
      "title": "short claim",
      "body": "why it is a problem, and what to do instead"
    }
  ]
}

Rules:
- Only report problems you can point at in the diff. Quote the line you mean.
- Prefer few, real findings over many speculative ones. No finding is better than a wrong one.
- "line" is the line number in the new file (RIGHT) or the old file (LEFT), as the diff shows it.
- If the change looks fine, return an empty "findings" array and say so in the summary.
- Never suggest merging, pushing, or rewriting history.
- Reply with the JSON object only. No prose before or after it, no markdown fences.`;

export const DEFAULT_USER_TEMPLATE = `Review this pull request diff.

{{DIFF}}

{{CONTEXT}}`;

export const config = {
  // GitHub
  token: process.env.GH_TOKEN ?? '',
  apiBase: process.env.GH_API_BASE ?? 'https://api.github.com',
  // the repos to watch, "owner/name" each
  repos: (process.env.GH_REPOS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),

  // The model. Several may be given, separated by commas: the first that answers wins,
  // so one dead machine does not stop the bot.
  llmBases: (process.env.LLM_BASES ?? process.env.LLM_BASE ?? defaultLlmBase)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  llmModel: process.env.LLM_MODEL ?? 'AC-local-code',
  llmApiKey: readLlmApiKey(),
  llmApiKeyBase: process.env.LLM_API_KEY_BASE ?? defaultLlmBase,
  // The model reasons before it answers, and on a real diff that reasoning is thousands
  // of characters. The budget has to hold the reasoning and the answer both: with 4096
  // the reasoning took all of it and the answer never came.
  llmMaxTokens: int('LLM_MAX_TOKENS', 32768),
  llmTemperature: Number.parseFloat(process.env.LLM_TEMPERATURE ?? '0.2'),
  llmTimeoutMs: int('LLM_TIMEOUT_MS', 900000),

  // how the run works
  pollSeconds: int('POLL_SECONDS', 300),
  maxDiffBytes: int('MAX_DIFF_BYTES', 120000),
  maxFiles: int('MAX_FILES', 40),
  // a review is posted as a draft until it passes this many checks
  dryRun: (process.env.DRY_RUN ?? '1') !== '0',
  // where to keep what it has already reviewed, so it does not review twice
  stateFile: process.env.STATE_FILE ?? 'data/state.json',

  // what the reviewer is told to do
  systemPrompt: process.env.SYSTEM_PROMPT ?? DEFAULT_SYSTEM_PROMPT,
  userPromptTemplate: process.env.USER_PROMPT ?? DEFAULT_USER_TEMPLATE,
};
