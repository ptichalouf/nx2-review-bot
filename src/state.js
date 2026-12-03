// What the bot has already looked at, so a pull request is not reviewed twice and a
// new commit on the same pull request is.

import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { dirname, join } from 'node:path';

export class State {
  constructor(file) {
    this.file = file;
    this.data = { reviewed: {} };
  }

  async load() {
    try {
      const raw = await readFile(this.file, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && parsed.reviewed) this.data = parsed;
    } catch {
      // no state yet, or it is unreadable: start empty rather than fail
    }
    return this;
  }

  /** The commit a pull request was last reviewed at, or null. */
  seen(repo, number) {
    return this.data.reviewed[`${repo}#${number}`] ?? null;
  }

  /** Has this pull request moved since it was last reviewed? */
  needsReview(repo, number, headSha) {
    const seen = this.seen(repo, number);
    if (!seen) return true;
    return seen.headSha !== headSha;
  }

  async mark(repo, number, headSha, info = {}) {
    this.data.reviewed[`${repo}#${number}`] = { headSha, at: new Date().toISOString(), ...info };
    await this.save();
  }

  async save() {
    await mkdir(dirname(this.file), { recursive: true });
    const tmp = join(dirname(this.file), `.${Date.now()}.tmp`);
    await writeFile(tmp, JSON.stringify(this.data, null, 2));
    await rename(tmp, this.file); // (written whole, then swapped in, so a crash leaves the old one)
  }
}
