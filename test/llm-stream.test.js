// The streaming read of the model's answer.
//
// A review that takes a minute of reasoning used to die with a reset socket, because
// the request held the connection open with nothing coming out of it. These tests check
// that the stream is read as it arrives, that the reasoning is counted apart from the
// answer, and that a stream that ends early is a failure rather than a short answer.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { parseReview } from '../src/llm.js';

/** A response body that hands out the given chunks, one read at a time. */
function bodyOf(chunks) {
  const encoder = new TextEncoder();
  let i = 0;
  return {
    getReader() {
      return {
        async read() {
          if (i >= chunks.length) return { done: true, value: undefined };
          const value = encoder.encode(chunks[i++]);
          return { done: false, value };
        },
      };
    },
  };
}

const chunk = (obj) => `data: ${JSON.stringify(obj)}\n\n`;

test('a chunk that is not JSON is skipped, not fatal', async () => {
  const res = {
    ok: true,
    status: 200,
    body: bodyOf(['data: not json\n\n', chunk({ choices: [{ delta: { content: 'x' } }] }), 'data: [DONE]\n\n']),
  };
  // (the reader is exercised through reviewDiff, with fetch stood in for)
  const original = globalThis.fetch;
  globalThis.fetch = async () => res;
  try {
    const { reviewDiff } = await import('../src/llm.js');
    const answer = await reviewDiff('a diff', {
      llmBases: ['http://model.invalid/v1'],
      context: null,
      model: 'm',
      systemPrompt: 's',
      userPrompt: '{{DIFF}}',
      maxTokens: 1000,
      temperature: 0,
      timeoutMs: 5000,
    });
    assert.equal(answer.text, 'x');
  } finally {
    globalThis.fetch = original;
  }
});

test('a stream with reasoning and no answer is a failure', async () => {
  const res = {
    ok: true,
    status: 200,
    body: bodyOf([
      chunk({ choices: [{ delta: { reasoning: 'thoughts' } }] }),
      chunk({ choices: [{ delta: {}, finish_reason: 'length' }] }),
      'data: [DONE]\n\n',
    ]),
  };
  const original = globalThis.fetch;
  globalThis.fetch = async () => res;
  try {
    const { reviewDiff } = await import('../src/llm.js');
    await assert.rejects(
      () =>
        reviewDiff('a diff', {
          llmBases: ['http://model.invalid/v1'],
          context: null,
          model: 'm',
          systemPrompt: 's',
          userPrompt: '{{DIFF}}',
          maxTokens: 100,
          temperature: 0,
          timeoutMs: 5000,
        }),
      /no answer/,
    );
  } finally {
    globalThis.fetch = original;
  }
});

test('the first model that answers wins, the others are not tried', async () => {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url) => {
    calls.push(url);
    return {
      ok: true,
      status: 200,
      body: bodyOf([chunk({ choices: [{ delta: { content: '{"summary":"ok","findings":[]}' } }] }), 'data: [DONE]\n\n']),
    };
  };
  try {
    const { reviewDiff } = await import('../src/llm.js');
    await reviewDiff('a diff', {
      llmBases: ['http://one.invalid/v1', 'http://two.invalid/v1'],
      context: null,
      model: 'm',
      systemPrompt: 's',
      userPrompt: '{{DIFF}}',
      maxTokens: 100,
      temperature: 0,
      timeoutMs: 5000,
    });
    assert.equal(calls.length, 1);
    assert.match(calls[0], /one\.invalid/);
  } finally {
    globalThis.fetch = original;
  }
});

test('a dead model is passed over, and the next one is tried', async () => {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url) => {
    calls.push(url);
    if (url.includes('one.invalid')) return { ok: false, status: 503, text: async () => 'busy' };
    return {
      ok: true,
      status: 200,
      body: bodyOf([chunk({ choices: [{ delta: { content: '{"summary":"ok","findings":[]}' } }] }), 'data: [DONE]\n\n']),
    };
  };
  try {
    const { reviewDiff } = await import('../src/llm.js');
    const answer = await reviewDiff('a diff', {
      llmBases: ['http://one.invalid/v1', 'http://two.invalid/v1'],
      context: null,
      model: 'm',
      systemPrompt: 's',
      userPrompt: '{{DIFF}}',
      maxTokens: 100,
      temperature: 0,
      timeoutMs: 5000,
    });
    assert.match(answer.text, /ok/);
    assert.equal(calls.length, 2);
  } finally {
    globalThis.fetch = original;
  }
});
