// Configuration, read from the environment. Nothing secret lives in the source tree:
// the token is read at call time (the same rule the rest of the fleet follows).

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

  // the model
  llmBase: process.env.LLM_BASE ?? 'http://192.168.1.15:8000/v1',
  llmModel: process.env.LLM_MODEL ?? 'ornith-1.5-122b-uncensored',
  // the model reasons before answering; a small cap makes it stop inside the reasoning
  llmMaxTokens: int('LLM_MAX_TOKENS', 4096),
  llmTemperature: Number.parseFloat(process.env.LLM_TEMPERATURE ?? '0.2'),
  llmTimeoutMs: int('LLM_TIMEOUT_MS', 300000),
  // the model reasons before it answers; on a long diff that reasoning can eat the whole
  // budget and leave no answer. Off by default, so a review is quick and lands.
  llmThinking: (process.env.LLM_THINKING ?? '0') !== '0',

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
