// Reading a unified diff: which files it touches, and which lines of the new file
// were added. A finding can only be commented on where GitHub can anchor it: an
// added line, in a file the pull request touches.

/** The files and the hunks of a unified diff. */
export function parseDiff(diff) {
  const files = [];
  let file = null;

  for (const line of String(diff).split('\n')) {
    if (line.startsWith('diff --git ')) {
      const m = line.match(/^diff --git a\/(.*) b\/(.*)$/);
      file = m
        ? { oldPath: m[1], path: m[2], hunks: [], added: new Set(), removed: new Set() }
        : { oldPath: null, path: line.slice('diff --git '.length), hunks: [], added: new Set(), removed: new Set() };
      files.push(file);
      continue;
    }
    if (!file) continue;
    if (line.startsWith('@@')) {
      const m = line.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
      if (m) file.hunks.push({ oldStart: Number(m[1]), newStart: Number(m[3]) });
      continue;
    }
    // the hunk header gives the line the next lines belong to
    const hunk = file.hunks[file.hunks.length - 1];
    if (!hunk) continue;
    if (line.startsWith('+') && !line.startsWith('+++')) {
      file.added.add(hunk.newStart);
      hunk.newStart++;
    } else if (line.startsWith('-') && !line.startsWith('---')) {
      file.removed.add(hunk.oldStart);
      hunk.oldStart++;
    } else if (line.startsWith(' ') || line === '') {
      // a context line. Git drops the trailing space of an empty one, so it arrives
      // as an empty string; it still takes a line number on both sides.
      hunk.newStart++;
      hunk.oldStart++;
    }
  }
  return files;
}

/**
 * Where a finding can be commented.
 *
 * GitHub anchors an inline comment to a line that the diff touched: an added line on
 * the right, a removed one on the left. A finding about a line the diff did not touch
 * cannot be anchored there, so it goes to the pull request as a whole instead of
 * being dropped.
 */
export function placeFindings(findings, files) {
  const byPath = new Map(files.map((f) => [f.path, f]));
  const placed = [];
  const loose = [];

  for (const finding of findings) {
    const file = byPath.get(finding.file) ?? byPath.get(finding.file.replace(/^b\//, ''));
    if (!file) {
      loose.push({ ...finding, reason: 'the diff does not touch that file' });
      continue;
    }
    const wanted = finding.side === 'LEFT' ? file.removed : file.added;
    if (!wanted.has(finding.line)) {
      loose.push({ ...finding, reason: 'that line is not one the diff changed' });
      continue;
    }
    placed.push(finding);
  }
  return { placed, loose };
}

/** The diff, cut down to what is worth sending: only the files, and only up to a size. */
export function trimDiff(diff, { maxBytes, maxFiles }) {
  const files = parseDiff(diff);
  let kept = [];
  let size = 0;
  let current = null;

  for (const line of String(diff).split('\n')) {
    if (line.startsWith('diff --git ')) {
      if (kept.length >= maxFiles) {
        current = null;
        continue;
      }
      current = [];
      kept.push(current);
    }
    if (!current) continue;
    const bytes = line.length + 1;
    if (size + bytes > maxBytes) {
      current.push('... (this file was cut, it is too long)');
      break;
    }
    size += bytes;
    current.push(line);
  }
  return { text: kept.map((l) => l.join('\n')).join('\n'), files: parseDiff(kept.map((l) => l.join('\n')).join('\n')) };
}
