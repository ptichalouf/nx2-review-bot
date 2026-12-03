// The model call: a chat completion against a local vLLM, and the JSON out of it.

/**
 * Ask the model for a review of a diff.
 *
 * The model reasons before it answers, so the answer arrives in `content` only once it
 * has room to finish; a small cap leaves it stuck inside its reasoning. We ask for a
 * good amount of room and treat a missing answer as a failure rather than guessing.
 */
export async function reviewDiff(diff, { llmBase, context, model, systemPrompt, userPrompt, maxTokens, temperature, timeoutMs, thinking, signal }) {
  const user = userPrompt.replace('{{DIFF}}', diff).replace('{{CONTEXT}}', contextBlock(context));

  const payload = {
    model,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: user },
    ],
    max_tokens: maxTokens,
    temperature,
    stream: false,
  };
  // The model reasons before it answers, and on a long diff that reasoning can eat the
  // whole token budget and leave no answer at all. Turning it off makes the review
  // quick and reliable; it is what the bot runs with.
  if (thinking === false) payload.chat_template_kwargs = { enable_thinking: false };

  const res = await fetch(`${llmBase}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    signal: signal ?? AbortSignal.timeout(timeoutMs),
  });

  if (!res.ok) {
    const detail = (await res.text()).slice(0, 400);
    throw new Error(`llm ${res.status} ${detail}`);
  }
  const body = await res.json();
  const choice = body?.choices?.[0];
  const text = choice?.message?.content ?? '';
  const finish = choice?.finish_reason ?? '?';
  if (!text.trim()) {
    throw new Error(`llm returned no answer (finish_reason=${finish})`);
  }
  return { text, finish, usage: body?.usage ?? null };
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
