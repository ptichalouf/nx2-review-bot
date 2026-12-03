// The model call: a chat completion against a local vLLM, and the JSON out of it.

/**
 * Ask the model for a review of a diff.
 *
 * Three things matter here, and each one cost a failure before it was right:
 *
 * - The model reasons before it answers. On a real diff that reasoning is thousands of
 *   characters, so the token budget has to be big enough to hold both the reasoning and
 *   the answer. A budget of 4096 was not: the reasoning ate it, the answer never came,
 *   and the call ended with `finish_reason: length` and nothing to read.
 *
 * - The call is streamed. A non-streamed request holds the connection open for the whole
 *   reasoning, which is longer than the socket timeout, so it died with a reset socket
 *   instead of an answer. Streaming keeps the connection alive and lets us see progress.
 *
 * - The model is asked for JSON only. If it answers in prose or wraps the JSON in a code
 *   fence, the JSON is dug out of it. If there is no JSON at all, that is a failure, not
 *   something to guess at: a review we cannot read is not a review we post.
 */
export async function reviewDiff(diff, {
  llmBases,
  context,
  model,
  systemPrompt,
  userPrompt,
  maxTokens,
  temperature,
  timeoutMs,
  signal,
  onProgress,
}) {
  const user = userPrompt.replace('{{DIFF}}', diff).replace('{{CONTEXT}}', contextBlock(context));
  const payload = {
    model,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: user },
    ],
    max_tokens: maxTokens,
    temperature,
    stream: true,
  };

  const errors = [];
  for (const base of llmBases) {
    try {
      return await reviewOn(base, payload, { timeoutMs, signal, onProgress });
    } catch (e) {
      errors.push(`${base}: ${e.message}`);
    }
  }
  throw new Error(`no model answered. ${errors.join(' | ')}`);
}

async function reviewOn(base, payload, { timeoutMs, signal, onProgress }) {
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    signal: signal ?? AbortSignal.timeout(timeoutMs),
  });

  if (!res.ok) {
    const detail = (await res.text()).slice(0, 400);
    throw new Error(`llm ${res.status} ${detail}`);
  }

  const { content, reasoning, finish } = await readStream(res, onProgress);
  if (!content.trim()) {
    throw new Error(`the model wrote ${reasoning.length} characters of reasoning and no answer (finish_reason=${finish})`);
  }
  return { text: content, finish, reasoningChars: reasoning.length };
}

/** Read a streamed completion, and count the reasoning apart from the answer. */
async function readStream(res, onProgress) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let content = '';
  let reasoning = '';
  let finish = '?';
  let lastReport = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (!line.startsWith('data: ')) continue;
      const data = line.slice(6).trim();
      if (data === '[DONE]') continue;
      let chunk;
      try {
        chunk = JSON.parse(data);
      } catch {
        continue;
      }
      const choice = chunk.choices?.[0];
      if (!choice) continue;
      const delta = choice.delta ?? {};
      if (delta.reasoning) reasoning += delta.reasoning;
      if (delta.content) content += delta.content;
      if (choice.finish_reason) finish = choice.finish_reason;
      if (onProgress && reasoning.length - lastReport > 2000) {
        lastReport = reasoning.length;
        onProgress({ reasoningChars: reasoning.length, contentChars: content.length });
      }
    }
  }
  return { content, reasoning, finish };
}

function contextBlock(context) {
  if (!context?.fileList?.length) return '';
  return `The change touches these files:\n${context.fileList.map((f) => `- ${f.file} (+${f.additions} -${f.deletions})`).join('\n')}`;
}

/**
 * Pull the JSON object out of the model's answer.
 *
 * The model is asked for JSON only, but it sometimes wraps it in prose or a code
 * fence. We take the outermost braces that hold a JSON object, and fail loudly if
 * there is none: a review we cannot read is not a review we post.
 */
export function parseReview(text) {
  const trimmed = text.trim();
  const candidates = [];

  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) candidates.push(fenced[1].trim());

  candidates.push(trimmed);

  const first = trimmed.indexOf('{');
  const last = trimmed.lastIndexOf('}');
  if (first !== -1 && last > first) candidates.push(trimmed.slice(first, last + 1));

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      if (parsed && typeof parsed === 'object') return normalize(parsed);
    } catch {
      // try the next shape
    }
  }
  throw new Error('the model did not answer with a JSON object');
}

const SEVERITIES = new Set(['blocker', 'important', 'nit']);

function normalize(parsed) {
  const findings = Array.isArray(parsed.findings) ? parsed.findings : [];
  return {
    summary: typeof parsed.summary === 'string' ? parsed.summary.trim() : '',
    findings: findings
      .filter((f) => f && typeof f === 'object')
      .map((f) => ({
        file: typeof f.file === 'string' ? f.file.trim() : '',
        line: Number.isFinite(Number(f.line)) ? Number(f.line) : null,
        side: f.side === 'LEFT' ? 'LEFT' : 'RIGHT',
        severity: SEVERITIES.has(f.severity) ? f.severity : 'nit',
        title: typeof f.title === 'string' ? f.title.trim() : '',
        body: typeof f.body === 'string' ? f.body.trim() : '',
      }))
      .filter((f) => f.file && f.line && (f.title || f.body)),
  };
}
