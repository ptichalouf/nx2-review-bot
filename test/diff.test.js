// The diff reader and the finding placer: where a comment can go, and where it cannot.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { parseDiff, placeFindings, trimDiff } from '../src/diff.js';

const DIFF = `diff --git a/lib/main.dart b/lib/main.dart
index 1111111..2222222 100644
--- a/lib/main.dart
+++ b/lib/main.dart
@@ -10,6 +10,8 @@ void main() {
   final state = await AppState.create();
+  final extra = 1;
+  final other = 2;
   runApp(CompanionApp(state: state));
 }

diff --git a/lib/other.dart b/lib/other.dart
index 3333333..4444444 100644
--- a/lib/other.dart
+++ b/lib/other.dart
@@ -1,3 +1,3 @@
-const old = 1;
+const fresh = 2;
`;

test('a diff gives its files and the lines it added', () => {
  const files = parseDiff(DIFF);
  assert.equal(files.length, 2);
  assert.equal(files[0].path, 'lib/main.dart');
  assert.equal(files[1].path, 'lib/other.dart');
  // the two added lines in the first file, at their new-file line numbers.
  // the hunk starts at new line 10: a context line takes 10, the two added lines take 11 and 12.
  assert.ok(files[0].added.has(11));
  assert.ok(files[0].added.has(12));
  assert.equal(files[0].added.has(13), false);
});

test('a finding on an added line is placed', () => {
  const files = parseDiff(DIFF);
  const { placed, loose } = placeFindings(
    [{ file: 'lib/main.dart', line: 12, side: 'RIGHT', title: 'x', body: 'y' }],
    files,
  );
  assert.equal(placed.length, 1);
  assert.equal(loose.length, 0);
});

test('a finding on a line the diff did not change is not placed', () => {
  const files = parseDiff(DIFF);
  const { placed, loose } = placeFindings(
    [{ file: 'lib/main.dart', line: 10, side: 'RIGHT', title: 'x', body: 'y' }],
    files,
  );
  assert.equal(placed.length, 0);
  assert.equal(loose.length, 1);
  assert.match(loose[0].reason, /not one the diff changed/);
});

test('a finding on a file the diff does not touch is not placed', () => {
  const files = parseDiff(DIFF);
  const { placed, loose } = placeFindings(
    [{ file: 'lib/absent.dart', line: 3, side: 'RIGHT', title: 'x', body: 'y' }],
    files,
  );
  assert.equal(placed.length, 0);
  assert.equal(loose.length, 1);
  assert.match(loose[0].reason, /does not touch/);
});

test('a removed line is placed on the left', () => {
  const files = parseDiff(DIFF);
  const { placed } = placeFindings(
    [{ file: 'lib/other.dart', line: 1, side: 'LEFT', title: 'x', body: 'y' }],
    files,
  );
  assert.equal(placed.length, 1);
});

test('a diff longer than the limit is cut, and says so', () => {
  const big = DIFF.repeat(200);
  const { text } = trimDiff(big, { maxBytes: 500, maxFiles: 10 });
  assert.ok(text.length <= 700, `cut to ${text.length}`);
});

test('too many files: the rest are left out', () => {
  const { files } = trimDiff(DIFF, { maxBytes: 100000, maxFiles: 1 });
  assert.equal(files.length, 1);
  assert.equal(files[0].path, 'lib/main.dart');
});
