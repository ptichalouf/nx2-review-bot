import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Runner } from '../src/runner.js';

test('configuration reads the key file before falling back to the environment', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'nx2-review-'));
  const file = join(dir, 'llm_api_key');
  const readKey = () => execFileSync(process.execPath, [
    '--input-type=module', '-e',
    "import { config } from './src/config.js'; console.log(config.llmApiKey)",
  ], {
    env: { ...process.env, LLM_API_KEY_FILE: file, LLM_API_KEY: 'test-env-key' },
    encoding: 'utf8',
  }).trim();

  try {
    assert.equal(readKey(), 'test-env-key');
    await writeFile(file, 'test-file-key\n');
    assert.equal(readKey(), 'test-file-key');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

for (const apiKey of ['test-key', '']) {
  test(apiKey ? 'review sends the configured bearer key' : 'local review omits authorization when no key is configured', async (t) => {
    const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(
      'data: {"choices":[{"delta":{"content":"{\\"summary\\":\\"ok\\",\\"findings\\":[]}"}}]}\n\n',
    ));
    const runner = new Runner({
      llmApiKey: apiKey,
      llmApiKeyBase: 'https://model.invalid/v1',
      llmBases: ['https://model.invalid/v1'],
      dryRun: true,
    });
    t.mock.method(runner.github, 'pullDiff', async () => 'a diff');
    t.mock.method(runner.state, 'mark', async () => {});

    const review = await runner.reviewOne({ repo: 'owner/test', number: 1 });
    assert.equal(review.reason, 'dry run');
    const headers = new Headers(fetch.mock.calls[0].arguments[1].headers);
    assert.equal(headers.get('Authorization'), apiKey ? 'Bearer test-key' : null);
  });
}

test('fallback from the authenticated endpoint leaves the local endpoint unauthenticated', async (t) => {
  const bases = ['https://model.invalid/v1', 'http://local.invalid/v1'];
  const fetch = t.mock.method(globalThis, 'fetch', async (url) => {
    if (url.startsWith(bases[0])) return new Response('unavailable', { status: 503 });
    return new Response('data: {"choices":[{"delta":{"content":"{}"}}]}\n\n');
  });
  const runner = new Runner({ llmApiKey: 'test-key', llmApiKeyBase: bases[0], llmBases: bases });
  t.mock.method(runner.github, 'pullDiff', async () => 'a diff');
  t.mock.method(runner.state, 'mark', async () => {});

  await runner.reviewOne({ repo: 'owner/test', number: 1 });
  const headers = fetch.mock.calls.map(({ arguments: [, request] }) => new Headers(request.headers));
  assert.deepEqual(headers.map((h) => h.get('Authorization')), ['Bearer test-key', null]);
});

test('errors do not include the bearer key', async (t) => {
  const keys = ['test-key', 'invalid\nkey'];
  const fetch = t.mock.method(globalThis, 'fetch', async () => {
    return new Response('received Bearer test-key', { status: 401 });
  });

  for (const apiKey of keys) {
    const base = 'https://model.invalid/v1';
    const runner = new Runner({ llmApiKey: apiKey, llmApiKeyBase: base, llmBases: [base] });
    t.mock.method(runner.github, 'pullDiff', async () => 'a diff');

    await assert.rejects(runner.reviewOne({ repo: 'owner/test', number: 1 }), {
      message: apiKey === 'test-key'
        ? 'no model answered. https://model.invalid/v1: llm 401 received Bearer [redacted]'
        : 'invalid model API key format',
    });
  }

  assert.equal(fetch.mock.callCount(), 1);
});

test('a direct HTTP endpoint receives no bearer key even when a key is loaded', async (t) => {
  const local = 'http://local.invalid/v1';
  const fetch = t.mock.method(globalThis, 'fetch', async () => {
    return new Response('data: {"choices":[{"delta":{"content":"{}"}}]}\n\n');
  });
  const runner = new Runner({ llmApiKey: 'test-key', llmApiKeyBase: local, llmBases: [local] });
  t.mock.method(runner.github, 'pullDiff', async () => 'a diff');
  t.mock.method(runner.state, 'mark', async () => {});

  await runner.reviewOne({ repo: 'owner/test', number: 1 });
  const headers = new Headers(fetch.mock.calls[0].arguments[1].headers);
  assert.equal(headers.get('Authorization'), null);
});
