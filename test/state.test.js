// What the bot remembers: a pull request is reviewed once, and again only when it moves.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { State } from '../src/state.js';

const tmp = async () => mkdtemp(join(tmpdir(), 'nx2review-'));

test('a pull request that was never seen needs a review', async () => {
  const dir = await tmp();
  const state = await new State(join(dir, 'state.json')).load();
  assert.equal(state.needsReview('o/r', 1, 'abc'), true);
  await rm(dir, { recursive: true, force: true });
});

test('a pull request at the same commit does not need a second review', async () => {
  const dir = await tmp();
  const state = await new State(join(dir, 'state.json')).load();
  await state.mark('o/r', 1, 'abc');
  assert.equal(state.needsReview('o/r', 1, 'abc'), false);
  await rm(dir, { recursive: true, force: true });
});

test('a pull request with a new commit needs a review again', async () => {
  const dir = await tmp();
  const state = await new State(join(dir, 'state.json')).load();
  await state.mark('o/r', 1, 'abc');
  assert.equal(state.needsReview('o/r', 1, 'def'), true);
  await rm(dir, { recursive: true, force: true });
});

test('the state survives being written and read again', async () => {
  const dir = await tmp();
  const file = join(dir, 'state.json');
  const first = await new State(file).load();
  await first.mark('o/r', 7, 'sha', { result: 'posted' });
  const second = await new State(file).load();
  assert.equal(second.seen('o/r', 7).headSha, 'sha');
  assert.equal(second.seen('o/r', 7).result, 'posted');
  await rm(dir, { recursive: true, force: true });
});
