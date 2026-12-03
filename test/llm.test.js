// Reading the model's answer: it is asked for JSON, and it sometimes answers in prose
// or in a code fence. Both have to end up as the same review.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { parseReview } from '../src/llm.js';

test('plain JSON is read', () => {
  const review = parseReview(
    JSON.stringify({
      summary: 'It does a thing.',
      findings: [{ file: 'a.dart', line: 12, side: 'RIGHT', severity: 'important', title: 'Bug', body: 'Why.' }],
    }),
  );
  assert.equal(review.summary, 'It does a thing.');
  assert.equal(review.findings.length, 1);
  assert.equal(review.findings[0].severity, 'important');
});

test('JSON in a code fence is read', () => {
  const review = parseReview(
    '```json\n{"summary": "ok", "findings": []}\n```',
  );
  assert.equal(review.summary, 'ok');
  assert.equal(review.findings.length, 0);
});

test('JSON with prose around it is read', () => {
  const review = parseReview(
    'Here is my review.\n{"summary": "ok", "findings": []}\nHope that helps.',
  );
  assert.equal(review.summary, 'ok');
});

test('an answer that is not JSON is an error, not a guess', () => {
  assert.throws(() => parseReview('I think it looks fine overall.'), /did not answer with a JSON object/);
});

test('a finding with an unknown severity becomes a nit', () => {
  const review = parseReview(
    JSON.stringify({ summary: '', findings: [{ file: 'a', line: 1, title: 't', body: 'b', severity: 'catastrophe' }] }),
  );
  assert.equal(review.findings[0].severity, 'nit');
});

test('a finding without a file or a line is dropped', () => {
  const review = parseReview(
    JSON.stringify({
      summary: '',
      findings: [
        { file: '', line: 1, title: 't', body: 'b' },
        { file: 'a', line: null, title: 't', body: 'b' },
        { file: 'a', line: 2, title: 't', body: 'b' },
      ],
    }),
  );
  assert.equal(review.findings.length, 1);
});

test('a missing findings list is an empty review, not an error', () => {
  const review = parseReview(JSON.stringify({ summary: 'nothing to say' }));
  assert.deepEqual(review.findings, []);
});
